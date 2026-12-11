import React from "react";
import { createContext, useContext, useEffect, useState } from "react";
import { io } from "socket.io-client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, Navigate, NavLink, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { apiRequest, SOCKET_URL } from "./api.js";
import {
  carConditions,
  employees,
  employeeIds,
  priorities,
  raceCars,
  raceStages,
  taskSchema,
  taskStatuses,
} from "./taskSchema.js";

const TaskContext = createContext(null);

function canManageTasks(user) {
  return user?.role === "admin" || user?.role === "manager";
}

function canUpdateTaskProgress(task, user) {
  if (canManageTasks(user)) return true;
  return user?.role === "employee"
    && ((task.assigneeUser && task.assigneeUser === user.id)
      || (user.employeeId && task.assigneeEmployeeId === user.employeeId));
}

function requestPulseAiOverSocket(payload) {
  return new Promise((resolve, reject) => {
    const socket = io(SOCKET_URL, {
      autoConnect: false,
      reconnection: false,
      timeout: 8000,
      withCredentials: true,
    });
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      finish(new Error("PulseAI timed out. Please try again."));
    }, 40_000);

    function finish(error, result) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      socket.disconnect();
      if (error) reject(error);
      else resolve(result);
    }

    socket.once("connect_error", () => {
      finish(new Error("Unable to connect to PulseAI. Check that the backend is running and sign in again."));
    });
    socket.once("connect", () => {
      socket.emit("pulseai:chat", payload, (response) => {
        if (response?.error) {
          finish(new Error(response.error.message || "PulseAI could not reply right now."));
          return;
        }
        if (!response?.data?.reply) {
          finish(new Error("PulseAI returned an invalid response."));
          return;
        }
        finish(null, response.data);
      });
    });
    socket.connect();
  });
}

function Logo() {
  return (
    <Link to="/" className="brand" aria-label="Fastline home">
      <span className="brand-mark" aria-hidden="true"><img src="/fastline-car-logo.png" alt="" /></span>
      <span>FASTLINE</span>
    </Link>
  );
}

function NotificationCenter() {
  const { user, taskAssignees, markEmployeeAccountLinked } = useContext(TaskContext);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [requests, setRequests] = useState([]);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState({});
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [isOpen, setIsOpen] = useState(false);

  async function loadCenter() {
    try {
      const [notificationData, loadedRequests] = await Promise.all([
        apiRequest("/notifications"),
        canManageTasks(user) ? apiRequest("/employees/join-requests") : Promise.resolve([]),
      ]);
      setNotifications(notificationData.notifications);
      setUnreadCount(notificationData.unreadCount);
      setRequests(loadedRequests);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load notifications.");
    }
  }

  useEffect(() => {
    loadCenter();
    const intervalId = window.setInterval(loadCenter, 20_000);
    return () => window.clearInterval(intervalId);
  }, [user.id, user.role]);

  async function handleRequest(requestId, action) {
    setBusyId(requestId);
    setError("");
    try {
      const result = await apiRequest(`/employees/join-requests/${requestId}/${action}`, {
        method: "POST",
        ...(action === "approve"
          ? { body: JSON.stringify({ employeeId: selectedEmployeeIds[requestId] }) }
          : {}),
      });
      if (action === "approve") markEmployeeAccountLinked(result);
      await loadCenter();
      setSelectedEmployeeIds((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to process this request.");
    } finally {
      setBusyId("");
    }
  }

  async function markNotificationRead(notificationId) {
    setBusyId(notificationId);
    setError("");
    try {
      await apiRequest(`/notifications/${notificationId}/read`, { method: "PATCH" });
      setNotifications((current) => current.map((notification) => (
        notification.id === notificationId ? { ...notification, read: true } : notification
      )));
      setUnreadCount((current) => Math.max(0, current - 1));
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : "Unable to mark notification as read.");
    } finally {
      setBusyId("");
    }
  }

  async function markAllRead() {
    setBusyId("all");
    setError("");
    try {
      await apiRequest("/notifications/read-all", { method: "POST" });
      setNotifications((current) => current.map((notification) => ({ ...notification, read: true })));
      setUnreadCount(0);
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : "Unable to mark notifications as read.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="notification-menu">
      <button
        type="button"
        className="notification-button"
        aria-label={`Notifications${unreadCount + requests.length ? `, ${unreadCount + requests.length} unread` : ""}`}
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen((open) => !open);
          if (!isOpen) loadCenter();
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {unreadCount + requests.length > 0 && <span className="notification-count">{unreadCount + requests.length}</span>}
      </button>
      {isOpen && (
        <section className="notification-panel" aria-label="Notifications">
          <div className="notification-heading">
            <strong>Notifications</strong>
            <button type="button" className="text-button notification-read-all" disabled={!unreadCount || busyId === "all"} onClick={markAllRead}>
              Mark all read
            </button>
          </div>
          {error && <p className="notification-error" role="alert">{error}</p>}
          {requests.length > 0 && (
            <div className="notification-section">
              <div className="notification-section-heading">Employee join requests <span>{requests.length} pending</span></div>
              {requests.map((joinRequest) => (
              <article className="notification-request" key={joinRequest.id}>
                <div>
                  <strong>{joinRequest.name}</strong>
                  <span>{joinRequest.email}</span>
                </div>
                <label>
                  Assign Employee ID
                  <select
                    value={selectedEmployeeIds[joinRequest.id] ?? ""}
                    onChange={(event) => setSelectedEmployeeIds((current) => ({
                      ...current,
                      [joinRequest.id]: event.target.value,
                    }))}
                  >
                    <option value="">Select an ID</option>
                    {employees.map((employee) => {
                      const employeeId = employeeIds[employee];
                      const isLinked = taskAssignees.some((assignee) =>
                        assignee.employeeId === employeeId && assignee.linkedAccount,
                      );
                      return (
                        <option key={employeeId} value={employeeId} disabled={isLinked}>
                          {employee} ({employeeId}){isLinked ? " — account linked" : ""}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <div className="notification-actions">
                  <button
                    type="button"
                    className="row-action-button"
                    disabled={busyId === joinRequest.id || !selectedEmployeeIds[joinRequest.id]}
                    onClick={() => handleRequest(joinRequest.id, "approve")}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="row-action-button row-action-danger"
                    disabled={busyId === joinRequest.id}
                    onClick={() => handleRequest(joinRequest.id, "reject")}
                  >
                    Decline
                  </button>
                </div>
              </article>
              ))}
            </div>
          )}
          <div className="notification-section">
            <div className="notification-section-heading">Recent activity</div>
            {notifications.length === 0
              ? <p className="notification-empty">{requests.length ? "No other activity yet." : "You’re all caught up."}</p>
              : notifications.map((notification) => (
                <article className={`activity-notification${notification.read ? "" : " unread-notification"}`} key={notification.id}>
                  <span className="notification-dot" aria-hidden="true" />
                  <div>
                    <p>{notification.message}</p>
                    <time dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString()}</time>
                  </div>
                  {!notification.read && (
                    <button
                      type="button"
                      className="notification-mark-read"
                      aria-label="Mark notification as read"
                      disabled={busyId === notification.id}
                      onClick={() => markNotificationRead(notification.id)}
                    >
                      Mark read
                    </button>
                  )}
                </article>
              ))}
          </div>
        </section>
      )}
    </div>
  );
}

function SiteHeader() {
  const { user, signOut } = useContext(TaskContext);

  return (
    <header className="site-header">
      <Logo />
      {user && (
        <nav className="site-nav" aria-label="Main navigation">
          <NavLink to="/dashboard" className={({ isActive }) => isActive ? "active" : ""}>Overview</NavLink>
          <NavLink to="/tasks" className={({ isActive }) => isActive ? "active" : ""}>Tasks</NavLink>
          <NavLink to="/projects" className={({ isActive }) => isActive ? "active" : ""}>Projects</NavLink>
          {canManageTasks(user) && <NavLink to="/team" className={({ isActive }) => isActive ? "active" : ""}>Team</NavLink>}
          <NavLink to="/race-control" className={({ isActive }) => isActive ? "active" : ""}>Race control</NavLink>
        </nav>
      )}
      {user
        ? <div className="header-actions"><NotificationCenter /><span className="account-name">{user.name}</span><button type="button" className="account-link" onClick={signOut}>Sign out</button>{canManageTasks(user) && <Link to="/tasks/new" className="header-action">New task <span aria-hidden="true">+</span></Link>}</div>
        : <div className="header-actions"><Link to="/login" className="account-link">Log in</Link><Link to="/register" className="account-link account-link-primary">Create account</Link></div>}
    </header>
  );
}

function SectionHeading({ eyebrow, title, description, action }) {
  return (
    <div className="section-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {description && <p className="section-description">{description}</p>}
      </div>
      {action}
    </div>
  );
}

function LandingPage() {
  return (
    <main>
      <section className="landing-hero">
        <img className="hero-car-background" src="/fastline-car-logo.png" alt="" aria-hidden="true" />
        <div className="hero-copy">
          <p className="eyebrow">YOUR RACE. YOUR TEAM. YOUR CONTROL.</p>
          <h1>Manage the race.<br />Own the result.</h1>
          <p className="hero-description">Bring race teams, cars, maintenance, and event tasks together in one clear motorsport workspace.</p>
          <div className="hero-actions">
            <Link to="/register" className="button button-dark">Create your workspace <span aria-hidden="true">&rarr;</span></Link>
            <Link to="/login" className="button button-light">Sign in</Link>
          </div>
          <div className="hero-note"><span className="note-line" /> From the garage to race day.</div>
        </div>
        <div className="hero-board" aria-label="Fastline workspace preview">
          <div className="board-top"><span className="board-label">RACE CONTROL / OVERVIEW</span><span className="board-date">LIVE</span></div>
          <div className="board-title"><div><span className="eyebrow">GARAGE STATUS</span><h2>Ready for the grid.</h2></div><span className="board-count">00<br /><small>OPEN TASKS</small></span></div>
          <div className="empty-board">
            <span className="start-line" aria-hidden="true" />
            <strong>Your pit wall starts here.</strong>
            <p>Set up a team, choose a car, and plan your first race.</p>
            <Link to="/team" className="board-footer">Build your race team <span aria-hidden="true">&nearr;</span></Link>
          </div>
        </div>
      </section>
      <section className="landing-proof">
        <span>TEAM / DRIVER</span><span>CAR / CONDITION</span><span>RACE / RESULTS</span>
      </section>
      <section className="landing-bottom">
        <div><p className="eyebrow">RACE OPERATIONS</p><h2>Every detail, race-ready.</h2></div>
        <p>Organize crew tasks, manage project cars, and track condition updates from preparation through race day.</p>
      </section>
    </main>
  );
}

function AuthPage({ isRegister = false }) {
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [accountType, setAccountType] = useState(isRegister ? "employee" : "");
  const { authenticate } = useContext(TaskContext);
  const navigate = useNavigate();

  async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    if (isRegister && formData.get("password") !== formData.get("confirmPassword")) {
      setMessage("Passwords do not match.");
      return;
    }

    const details = {
      email: formData.get("email"),
      password: formData.get("password"),
    };
    if (isRegister) {
      details.name = formData.get("name");
      if (formData.get("role") === "employee") {
        details.workspaceAdminEmail = formData.get("workspaceAdminEmail");
      }
    }
    details.role = formData.get("role");

    setMessage("");
    setIsSubmitting(true);
    try {
      const authenticatedUser = await authenticate(isRegister ? "/auth/register" : "/auth/login", details);
      if (isRegister && authenticatedUser.approvalStatus === "pending") {
        setMessage(`Join request sent to ${details.workspaceAdminEmail}. You can sign in once the workspace admin approves it.`);
      } else if (isRegister && authenticatedUser.requestedRole === "admin") {
        setMessage("Your account is active as an Employee. Admin access is pending approval.");
      } else {
        navigate("/dashboard");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to authenticate.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <p className="eyebrow">FASTLINE WORKSPACE</p>
      <h1>{isRegister ? "Create your account" : "Welcome back"}</h1>
      <p className="section-description">{isRegister ? "Start making room for the work that matters." : "Sign in to pick up where you left off."}</p>
      <form className="auth-form" onSubmit={handleSubmit}>
        {isRegister && <label>Full name<input type="text" name="name" autoComplete="name" required /></label>}
        <label>Email address<input type="email" name="email" autoComplete="email" required /></label>
        <label>Password<input type="password" name="password" autoComplete={isRegister ? "new-password" : "current-password"} minLength="8" maxLength="128" required /></label>
        {(
          <label>
            Account type
            <select name="role" value={accountType} onChange={(event) => setAccountType(event.target.value)} required>
              <option value="" disabled>Select account type</option>
              <option value="admin">Admin</option>
              <option value="employee">Employee</option>
            </select>
          </label>
        )}
        {isRegister && accountType === "employee" && (
          <label>
            Workspace admin email
            <input type="email" name="workspaceAdminEmail" autoComplete="email" placeholder="admin@example.com" required />
            <small>Enter the email address of the admin whose workspace you want to join.</small>
          </label>
        )}
        {isRegister && <label>Confirm password<input type="password" name="confirmPassword" autoComplete="new-password" minLength="8" required /></label>}
        <button className="button button-dark" type="submit" disabled={isSubmitting}>{isSubmitting ? "Please wait..." : isRegister ? "Create account" : "Sign in"}</button>
      </form>
      {message && <p className="auth-message" role="status">{message}</p>}
      <p className="auth-switch">{isRegister ? "Already have an account?" : "New to Fastline?"} <Link to={isRegister ? "/login" : "/register"}>{isRegister ? "Sign in" : "Create an account"}</Link></p>
    </main>
  );
}

function TaskRows() {
  const { tasks: createdTasks, updateTask, deleteTask, user } = useContext(TaskContext);
  const [busyTaskId, setBusyTaskId] = useState("");

  if (createdTasks.length === 0) {
    return <div className="empty-state"><strong>Nothing on the board yet.</strong><span>{canManageTasks(user) ? "Add a task to get your workspace moving." : "No tasks have been created in this workspace yet."}</span>{canManageTasks(user) && <Link to="/tasks/new" className="text-link">Create your first task &rarr;</Link>}</div>;
  }

  async function handleStatusChange(taskId, nextStatus) {
    setBusyTaskId(taskId);
    try {
      await updateTask(taskId, { status: nextStatus });
    } finally {
      setBusyTaskId("");
    }
  }

  async function handleDelete(taskId) {
    setBusyTaskId(taskId);
    try {
      await deleteTask(taskId);
    } finally {
      setBusyTaskId("");
    }
  }

  return (
    <div className="task-table">
      {createdTasks.map((task) => {
        const isBusy = busyTaskId === task.id;
        return (
          <article className="task-row" key={task.id}>
            <span className={`task-marker ${task.status === "Completed" ? "completed-marker" : "active-marker"}`} />
            <div className="task-name">
              <strong>{task.title}</strong>
              <small>{task.team} · {task.priority} · {task.description}</small>
            </div>
            <span className="task-owner">{task.assignee} {task.assigneeEmployeeId && `(${task.assigneeEmployeeId})`}</span>
            <span className="task-date">{task.dueDate}</span>
            {canUpdateTaskProgress(task, user)
              ? <label className="task-status-control">
                <span className="sr-only">Status for {task.title}</span>
                <select
                  aria-label={`Progress for ${task.title}`}
                  value={task.status}
                  disabled={isBusy}
                  onChange={(event) => handleStatusChange(task.id, event.target.value)}
                >
                  {taskStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </label>
              : <span className="task-status-readonly">{task.status}</span>}
            {canManageTasks(user) && <div className="row-actions">
              <Link to={`/tasks/${task.id}/edit`} className="row-action-button">Edit</Link>
              <button
                type="button"
                className="row-action-button row-action-danger"
                disabled={isBusy}
                onClick={() => handleDelete(task.id)}
              >
                Delete
              </button>
            </div>}
          </article>
        );
      })}
    </div>
  );
}

function DashboardPage() {
  const { tasks, teams, raceProjects, user } = useContext(TaskContext);
  const isEmployee = user.role === "employee";
  const inProgressCount = tasks.filter((task) => task.status === "In Progress").length;
  const completedCount = tasks.filter((task) => task.status === "Completed").length;

  return (
    <main className="workspace-page">
      <SectionHeading eyebrow="YOUR WORKSPACE" title={`Welcome, ${user.name}.`} description="A clear view of what's moving with your team."
        action={canManageTasks(user) && <Link to="/tasks/new" className="button button-dark">+ Create task</Link>} />
      <div className="stat-grid">
        <article><span>{isEmployee ? "WORKSPACE TASKS" : "RACE TASKS"}</span><strong>{tasks.length}</strong><small>Across your workspace</small></article>
        <article><span>IN PROGRESS</span><strong>{inProgressCount}</strong><small>Moving forward today</small></article>
        <article><span>COMPLETED</span><strong>{completedCount}</strong><small>Finished tasks</small></article>
        <article><span>RACE TEAMS</span><strong>{teams.length}</strong><small>Crews in your garage</small></article>
        <article><span>RACE PROJECTS</span><strong>{raceProjects.length}</strong><small>Cars on your calendar</small></article>
      </div>
      <section className="content-card">
        <div className="card-heading"><div><p className="eyebrow">YOUR WORKSPACE</p><h2>Current tasks</h2></div><Link to="/tasks" className="text-link">View all tasks &rarr;</Link></div>
        <TaskRows />
      </section>
    </main>
  );
}

function TasksPage() {
  const { tasks: createdTasks, user } = useContext(TaskContext);
  const isEmployee = user.role === "employee";

  return (
    <main className="workspace-page">
      <SectionHeading eyebrow={isEmployee ? "YOUR WORK / TASKS" : "WORKSPACE / TASKS"} title="All tasks" description={isEmployee ? "View the workspace task board and update progress on tasks assigned to you." : "Keep the next steps visible and moving."}
        action={canManageTasks(user) && <Link to="/tasks/new" className="button button-dark">+ Create task</Link>} />
      <section className="content-card">
        <div className="card-heading"><div><p className="eyebrow">TASK BOARD</p><h2>Tasks in your workspace</h2></div><span className="quiet-count">{createdTasks.length} items</span></div>
        <TaskRows />
      </section>
    </main>
  );
}

function FieldError({ id, children }) {
  return children ? <span id={id} className="field-error" role="alert">{children}</span> : null;
}

const EMPTY_TASK_FORM = {
  title: "",
  description: "",
  assigneeEmployeeId: "",
  team: "",
  priority: "",
  dueDate: "",
  status: "",
};

function TaskFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { tasks, addTask, updateTask, teams, taskAssignees } = useContext(TaskContext);
  const existingTask = isEdit ? tasks.find((task) => task.id === id) : null;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(taskSchema),
    defaultValues: EMPTY_TASK_FORM,
  });

  useEffect(() => {
    if (existingTask) {
      reset({
        title: existingTask.title,
        description: existingTask.description,
        assigneeEmployeeId: existingTask.assigneeEmployeeId ?? "",
        team: existingTask.team,
        priority: existingTask.priority,
        dueDate: existingTask.dueDate,
        status: existingTask.status,
      });
    } else if (!isEdit) {
      reset(EMPTY_TASK_FORM);
    }
  }, [existingTask, isEdit, reset]);

  if (isEdit && !existingTask) {
    return (
      <main className="workspace-page">
        <SectionHeading eyebrow="TASKS / EDIT TASK" title="Task not found" description="This task may have been deleted." />
        <Link to="/tasks" className="button button-dark">Back to tasks</Link>
      </main>
    );
  }

  function onSubmit(data) {
    const request = isEdit ? updateTask(id, data) : addTask(data);
    return request.then((saved) => {
      if (saved) navigate("/tasks");
    });
  }

  return (
    <main className="workspace-page">
      <SectionHeading
        eyebrow={isEdit ? "TASKS / EDIT TASK" : "TASKS / NEW TASK"}
        title={isEdit ? "Edit task" : "Create a new task"}
        description={isEdit ? "Update task details, owner, or status." : "Give the team a clear next step."}
      />
      <form className="create-form" onSubmit={handleSubmit(onSubmit)} noValidate>
        <section className="form-section">
          <div className="card-heading"><div><p className="eyebrow">01 / DETAILS</p><h2>What needs to get done?</h2></div></div>
          <div className="form-field">
            <label htmlFor="title">Task title <span>*</span></label>
            <input id="title" placeholder="e.g. Finalize homepage wireframes" aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? "title-error" : undefined} {...register("title")} />
            <FieldError id="title-error">{errors.title?.message}</FieldError>
          </div>
          <div className="form-field">
            <label htmlFor="description">Description <span>*</span></label>
            <textarea id="description" rows="4" placeholder="Add helpful context for the person taking this on..." aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? "description-error" : undefined} {...register("description")} />
            <FieldError id="description-error">{errors.description?.message}</FieldError>
          </div>
        </section>
        <section className="form-section">
          <div className="card-heading"><div><p className="eyebrow">02 / PLANNING</p><h2>Owner and timing</h2></div></div>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="assigneeEmployeeId">Assigned employee <span>*</span></label>
              <select id="assigneeEmployeeId" aria-invalid={Boolean(errors.assigneeEmployeeId)} aria-describedby={errors.assigneeEmployeeId ? "assignee-error" : undefined} {...register("assigneeEmployeeId")}>
                <option value="">Select an employee</option>{taskAssignees.map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.name} ({employee.employeeId}){employee.linkedAccount ? " — account linked" : ""}</option>)}
              </select>
              <FieldError id="assignee-error">{errors.assigneeEmployeeId?.message}</FieldError>
              <small>Employees without linked accounts can be assigned tasks but cannot sign in to view them.</small>
            </div>
            <div className="form-field">
              <label htmlFor="team">Race team <span>*</span></label>
              <select id="team" aria-invalid={Boolean(errors.team)} aria-describedby={errors.team ? "team-error" : undefined} {...register("team")}>
                <option value="">{teams.length ? "Select a team" : "Create a team first"}</option>
                {teams.map((team) => <option key={team.id} value={team.name}>{team.name}</option>)}
              </select>
              <FieldError id="team-error">{errors.team?.message}</FieldError>
              {!teams.length && <Link className="form-helper-link" to="/team">Create a race team</Link>}
            </div>
            <div className="form-field">
              <label htmlFor="priority">Priority <span>*</span></label>
              <select id="priority" aria-invalid={Boolean(errors.priority)} aria-describedby={errors.priority ? "priority-error" : undefined} {...register("priority")}>
                <option value="">Select priority</option>{priorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
              </select>
              <FieldError id="priority-error">{errors.priority?.message}</FieldError>
            </div>
            <div className="form-field">
              <label htmlFor="dueDate">Due date <span>*</span></label>
              <input id="dueDate" type="date" aria-invalid={Boolean(errors.dueDate)} aria-describedby={errors.dueDate ? "due-date-error" : undefined} {...register("dueDate")} />
              <FieldError id="due-date-error">{errors.dueDate?.message}</FieldError>
            </div>
            <div className="form-field">
              <label htmlFor="status">Task status <span>*</span></label>
              <select id="status" aria-invalid={Boolean(errors.status)} aria-describedby={errors.status ? "status-error" : undefined} {...register("status")}>
                <option value="">Select status</option>{taskStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
              <FieldError id="status-error">{errors.status?.message}</FieldError>
            </div>
          </div>
        </section>
        <div className="form-actions">
          <span><span className="required-mark">*</span> Required fields</span>
          <div>
            <Link to="/tasks" className="button button-light">Cancel</Link>
            <button className="button button-dark" disabled={isSubmitting} type="submit">
              {isSubmitting ? (isEdit ? "Saving..." : "Creating...") : (isEdit ? "Save changes" : "Create task")}
            </button>
          </div>
        </div>
      </form>
    </main>
  );
}

function EmployeeProfileCard({ employee, profile, onUpload }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function handlePhotoChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPEG, PNG, or WebP photo.");
      event.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Choose a photo smaller than 5 MB.");
      event.target.value = "";
      return;
    }

    setUploading(true);
    setError("");
    try {
      const photo = await uploadCloudinaryFile(file, "/cloudinary/employee-photo-signature", "image");
      const saved = await onUpload(employee, photo);
      if (!saved) setError("Unable to save this employee photo.");
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Unable to upload this employee photo.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  return (
    <article className="employee-profile-card">
      {profile?.photo?.url
        ? <img className="employee-profile-avatar" src={profile.photo.url} alt={`${employee} profile`} />
        : <span className="employee-profile-avatar employee-profile-placeholder" aria-hidden="true">{employee.slice(-2)}</span>}
      <div className="employee-profile-info"><strong>{employee}</strong><span>{profile?.employeeId ?? employeeIds[employee]} · {profile?.photo ? "Profile photo added" : "No profile photo yet"}</span></div>
      <label className="row-action-button employee-photo-button">
        {uploading ? "Uploading..." : profile?.photo ? "Change photo" : "Add photo"}
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={handlePhotoChange} />
      </label>
      {error && <span className="employee-profile-error" role="alert">{error}</span>}
    </article>
  );
}

function TeamPage() {
  const {
    teams,
    addTeam,
    updateTeam,
    deleteTeam,
    employeeProfiles,
    saveEmployeePhoto,
    taskAssignees,
    linkEmployeeAccount,
  } = useContext(TaskContext);
  const [editingTeamId, setEditingTeamId] = useState(null);
  const [teamName, setTeamName] = useState("");
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [formError, setFormError] = useState("");
  const [employeeEmail, setEmployeeEmail] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [linkMessage, setLinkMessage] = useState("");

  async function handleLinkEmployee(event) {
    event.preventDefault();
    setLinkMessage("");
    const linked = await linkEmployeeAccount(employeeEmail, employeeId);
    if (linked) {
      setLinkMessage("Employee account linked. They can now sign in to view assigned tasks and workspace projects.");
      setEmployeeEmail("");
      setEmployeeId("");
    }
  }

  function toggleMember(employee) {
    setSelectedMembers((current) => current.includes(employee)
      ? current.filter((member) => member !== employee)
      : [...current, employee]);
  }

  function resetTeamForm() {
    setEditingTeamId(null);
    setTeamName("");
    setSelectedMembers([]);
    setFormError("");
  }

  function startEditTeam(team) {
    setEditingTeamId(team.id);
    setTeamName(team.name);
    setSelectedMembers(team.members);
    setFormError("");
  }

  async function handleSubmitTeam(event) {
    event.preventDefault();
    const trimmedName = teamName.trim();

    if (!trimmedName || selectedMembers.length === 0) {
      setFormError("Add a team name and select at least one team member.");
      return;
    }

    const payload = { name: trimmedName, members: selectedMembers };
    const saved = editingTeamId ? await updateTeam(editingTeamId, payload) : await addTeam(payload);
    if (!saved) return;
    resetTeamForm();
  }

  async function handleDeleteTeam(teamId) {
    const deleted = await deleteTeam(teamId);
    if (deleted && editingTeamId === teamId) {
      resetTeamForm();
    }
  }

  return (
    <main className="workspace-page">
      <SectionHeading eyebrow="RACE CONTROL / CREW" title="Race teams" description="Build a crew and assign them to race tasks." />
      <form className="content-card management-form" onSubmit={handleLinkEmployee}>
        <div className="card-heading">
          <div>
            <p className="eyebrow">EMPLOYEE ACCESS</p>
            <h2>Link an Employee account</h2>
          </div>
        </div>
        <p>Employees must create an account first. Link their email to an Employee ID so they can see their assigned tasks and this workspace’s projects.</p>
        <div className="management-grid">
          <label className="management-field">
            Employee email
            <input
              type="email"
              autoComplete="email"
              value={employeeEmail}
              onChange={(event) => setEmployeeEmail(event.target.value)}
              placeholder="employee@example.com"
              required
            />
          </label>
          <label className="management-field">
            Employee ID
            <select value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} required>
              <option value="" disabled>Select an available Employee ID</option>
              {taskAssignees.filter((employee) => !employee.linkedAccount).map((employee) => (
                <option key={employee.employeeId} value={employee.employeeId}>
                  {employee.name} ({employee.employeeId})
                </option>
              ))}
            </select>
          </label>
        </div>
        {linkMessage && <p role="status">{linkMessage}</p>}
        <div className="management-actions">
          <button className="button button-dark" type="submit" disabled={!taskAssignees.some((employee) => !employee.linkedAccount)}>
            Link account
          </button>
        </div>
        <div className="team-directory">
          {taskAssignees.filter((employee) => employee.linkedAccount).map((employee) => (
            <p key={employee.employeeId}>{employee.name} ({employee.employeeId}) · {employee.email}</p>
          ))}
        </div>
      </form>
      <form className="content-card management-form" onSubmit={handleSubmitTeam}>
        <div className="card-heading">
          <div>
            <p className="eyebrow">{editingTeamId ? "EDIT CREW" : "NEW CREW"}</p>
            <h2>{editingTeamId ? "Update team" : "Create a team"}</h2>
          </div>
        </div>
        <label className="management-field">
          Team name
          <input name="teamName" minLength="2" placeholder="e.g. Track support" value={teamName} onChange={(event) => setTeamName(event.target.value)} required />
        </label>
        <fieldset className="member-picker">
          <legend>Choose team members</legend>
          <div className="member-options">
            {employees.map((employee) => (
              <label key={employee}>
                <input type="checkbox" checked={selectedMembers.includes(employee)} onChange={() => toggleMember(employee)} />
                <span>{employee}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {formError && <p className="form-error" role="alert">{formError}</p>}
        <div className="management-actions">
          <button className="button button-dark" type="submit">{editingTeamId ? "Save changes" : "Create team"}</button>
          {editingTeamId && <button className="button button-light" type="button" onClick={resetTeamForm}>Cancel</button>}
        </div>
      </form>
      <section className="employee-directory">
        <div className="card-heading"><div><p className="eyebrow">EMPLOYEE PROFILES</p><h2>Team member photos</h2></div></div>
        <div className="employee-profile-grid">
          {employees.map((employee) => (
            <EmployeeProfileCard
              key={employee}
              employee={employee}
              profile={employeeProfiles.find((item) => item.name === employee)}
              onUpload={saveEmployeePhoto}
            />
          ))}
        </div>
      </section>
      <section className="team-directory">
        <div className="card-heading"><div><p className="eyebrow">YOUR GARAGE</p><h2>Teams</h2></div><span className="quiet-count">{teams.length} teams</span></div>
        {teams.length === 0
          ? <div className="content-card empty-state"><strong>No teams yet.</strong><span>Create your first crew to assign race tasks.</span></div>
          : <div className="team-grid">{teams.map((team) => (
            <article className="team-card" key={team.id}>
              <span className="team-avatar">#</span>
              <div><strong>{team.name}</strong><span>{team.members.join(", ")}</span></div>
              <span className="member-status">{team.members.length} MEMBERS</span>
              <div className="row-actions">
                <button type="button" className="row-action-button" onClick={() => startEditTeam(team)}>Edit</button>
                <button type="button" className="row-action-button row-action-danger" onClick={() => handleDeleteTeam(team.id)}>Delete</button>
              </div>
            </article>
          ))}</div>}
      </section>
    </main>
  );
}

const EMPTY_PROJECT_FORM = { name: "", car: "", condition: "", stage: "", image: null };

async function uploadCloudinaryFile(file, signaturePath, resourceType) {
  const signature = await apiRequest(signaturePath, { method: "POST" });
  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", signature.apiKey);
  formData.append("timestamp", String(signature.timestamp));
  formData.append("folder", signature.folder);
  formData.append("public_id", signature.publicId);
  formData.append("signature", signature.signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/${resourceType}/upload`, {
    method: "POST",
    body: formData,
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error?.message || "Cloudinary could not upload this image.");
  }
  const expectedDeliveryPrefix = `https://res.cloudinary.com/${signature.cloudName}/${resourceType}/upload/`;
  if (
    ![signature.publicId, `${signature.folder}/${signature.publicId}`].includes(result.public_id)
    || typeof result.secure_url !== "string"
    || !result.secure_url.startsWith(expectedDeliveryPrefix)
  ) {
    throw new Error("Cloudinary returned an unexpected image response.");
  }

  return { folder: signature.folder, publicId: signature.publicId, url: result.secure_url };
}

async function uploadProjectImage(file) {
  return uploadCloudinaryFile(file, "/cloudinary/project-image-signature", "image");
}

function ProjectsPage() {
  const { raceProjects, addRaceProject, updateRaceProject, deleteRaceProject, user } = useContext(TaskContext);
  const canManageProjects = canManageTasks(user);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [projectForm, setProjectForm] = useState(EMPTY_PROJECT_FORM);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [projectError, setProjectError] = useState("");

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl("");
      return undefined;
    }

    const objectUrl = URL.createObjectURL(imageFile);
    setImagePreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [imageFile]);

  function resetProjectForm() {
    setEditingProjectId(null);
    setProjectForm(EMPTY_PROJECT_FORM);
    setImageFile(null);
    setProjectError("");
  }

  function startEditProject(project) {
    setEditingProjectId(project.id);
    setProjectForm({
      name: project.name,
      car: project.car,
      condition: project.condition,
      stage: project.stage,
      image: project.image ?? null,
    });
    setImageFile(null);
    setProjectError("");
  }

  function handleImageSelection(event) {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      setImageFile(null);
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setProjectError("Choose a JPEG, PNG, or WebP image.");
      event.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setProjectError("Choose an image smaller than 5 MB.");
      event.target.value = "";
      return;
    }
    setProjectError("");
    setImageFile(file);
  }

  async function handleSubmitProject(event) {
    event.preventDefault();
    const payload = { ...projectForm, name: projectForm.name.trim() };
    setProjectError("");
    try {
      if (imageFile) {
        setIsUploadingImage(true);
        payload.image = await uploadProjectImage(imageFile);
      }
      const saved = editingProjectId
        ? await updateRaceProject(editingProjectId, payload)
        : await addRaceProject(payload);
      if (saved) resetProjectForm();
    } catch (error) {
      setProjectError(error instanceof Error ? error.message : "Unable to upload the project image.");
    } finally {
      setIsUploadingImage(false);
    }
  }

  async function handleDeleteProject(projectId) {
    const deleted = await deleteRaceProject(projectId);
    if (deleted && editingProjectId === projectId) {
      resetProjectForm();
    }
  }

  return (
    <main className="workspace-page">
      <SectionHeading
        eyebrow="RACE CONTROL / PROJECTS"
        title="Race projects"
        description={canManageProjects
          ? "Match a project with a car, condition, and race stage."
          : "View race projects in your workspace."}
      />
      {canManageProjects && <form className="content-card management-form" onSubmit={handleSubmitProject}>
        <div className="card-heading">
          <div>
            <p className="eyebrow">{editingProjectId ? "EDIT PROJECT" : "NEW PROJECT"}</p>
            <h2>{editingProjectId ? "Update race project" : "Plan a race project"}</h2>
          </div>
        </div>
        <div className="management-grid">
          <label className="management-field">
            Project name
            <input name="projectName" minLength="2" placeholder="e.g. Summer circuit series" value={projectForm.name} onChange={(event) => setProjectForm((current) => ({ ...current, name: event.target.value }))} required />
          </label>
          <label className="management-field">
            Race car
            <select name="car" value={projectForm.car} onChange={(event) => setProjectForm((current) => ({ ...current, car: event.target.value }))} required>
              <option value="" disabled>Choose a car</option>
              {raceCars.map((car) => <option key={car}>{car}</option>)}
            </select>
          </label>
          <label className="management-field">
            Car condition
            <select name="condition" value={projectForm.condition} onChange={(event) => setProjectForm((current) => ({ ...current, condition: event.target.value }))} required>
              <option value="" disabled>Choose condition</option>
              {carConditions.map((condition) => <option key={condition}>{condition}</option>)}
            </select>
          </label>
          <label className="management-field">
            Race stage
            <select name="stage" value={projectForm.stage} onChange={(event) => setProjectForm((current) => ({ ...current, stage: event.target.value }))} required>
              <option value="" disabled>Choose stage</option>
              {raceStages.map((stage) => <option key={stage}>{stage}</option>)}
            </select>
          </label>
          <label className="management-field project-image-field">
            Car photo (JPEG, PNG, WebP · max 5 MB)
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleImageSelection} />
          </label>
        </div>
        {(imagePreviewUrl || projectForm.image?.url) && (
          <img
            className="project-image-preview"
            src={imagePreviewUrl || projectForm.image.url}
            alt="Selected race car"
          />
        )}
        {projectError && <p className="form-error" role="alert">{projectError}</p>}
        <div className="management-actions">
          <button className="button button-dark" type="submit" disabled={isUploadingImage}>{isUploadingImage ? "Uploading image..." : editingProjectId ? "Save changes" : "Create race project"}</button>
          {editingProjectId && <button className="button button-light" type="button" onClick={resetProjectForm}>Cancel</button>}
        </div>
      </form>}
      <section className="project-directory">
        <div className="card-heading"><div><p className="eyebrow">RACE CALENDAR</p><h2>Projects</h2></div><span className="quiet-count">{raceProjects.length} projects</span></div>
        {raceProjects.length === 0
          ? <div className="content-card empty-state"><strong>No race projects yet.</strong><span>Create a project and select one of your cars.</span></div>
          : <div className="race-project-grid">{raceProjects.map((project) => (
            <article className="race-project-card" key={project.id}>
              {project.image?.url && <img className="race-project-image" src={project.image.url} alt={`${project.car} for ${project.name}`} loading="lazy" />}
              <div className="card-heading">
                <p className="eyebrow">{project.stage}</p>
                {canManageProjects && <div className="row-actions">
                  <button type="button" className="row-action-button" onClick={() => startEditProject(project)}>Edit</button>
                  <button type="button" className="row-action-button row-action-danger" onClick={() => handleDeleteProject(project.id)}>Delete</button>
                </div>}
              </div>
              <h3>{project.name}</h3>
              <dl><div><dt>CAR</dt><dd>{project.car}</dd></div><div><dt>CONDITION</dt><dd>{project.condition}</dd></div></dl>
            </article>
          ))}</div>}
      </section>
    </main>
  );
}

function RaceControlPage() {
  const [snapshot, setSnapshot] = useState(null);
  const [selectedCarId, setSelectedCarId] = useState("");
  const [question, setQuestion] = useState("");
  const [chatMessages, setChatMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [telemetryError, setTelemetryError] = useState("");
  const [assistantError, setAssistantError] = useState("");

  useEffect(() => {
    let active = true;
    async function refreshTelemetry() {
      try {
        const latest = await apiRequest("/telemetry");
        if (active) {
          setSnapshot(latest);
          setTelemetryError("");
        }
      } catch (error) {
        if (active) setTelemetryError(error instanceof Error ? error.message : "Unable to load telemetry.");
      }
    }

    refreshTelemetry();
    const timer = window.setInterval(refreshTelemetry, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const selectedCar = snapshot?.cars.find((car) => car.id === selectedCarId) ?? snapshot?.cars[0];

  async function askPulseAI(event) {
    event.preventDefault();
    const content = question.trim();
    if (!content) return;

    const nextMessages = [...chatMessages.slice(-18), { role: "user", content }];
    setBusy(true);
    setAssistantError("");
    try {
      const result = await requestPulseAiOverSocket({
        messages: nextMessages,
        ...(selectedCar ? { carId: selectedCar.id } : {}),
      });
      setChatMessages([...nextMessages, { role: "assistant", content: result.reply }]);
      setQuestion("");
    } catch (error) {
      setAssistantError(error instanceof Error ? error.message : "PulseAI could not reply right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="workspace-page">
      <SectionHeading eyebrow="RACE CONTROL / LIVE FEED" title="Race control" description="Monitor simulated car telemetry and ask PulseAI for race-management insights." />
      {telemetryError && <p className="race-error" role="alert">{telemetryError}</p>}
      {snapshot && (
        <section className="content-card telemetry-card">
          <div className="card-heading">
            <div><p className="eyebrow">SIMULATED FEED · NOT VEHICLE TELEMETRY</p><h2>Live car details</h2></div>
            <span className="live-indicator"><i /> UPDATING EVERY 2 SECONDS</span>
          </div>
          <div className="telemetry-toolbar">
            <label htmlFor="telemetry-car">Race car</label>
            <select id="telemetry-car" value={selectedCar?.id ?? ""} onChange={(event) => setSelectedCarId(event.target.value)}>
              {snapshot.cars.map((car) => <option key={car.id} value={car.id}>{car.name}</option>)}
            </select>
            {selectedCar && <span className="telemetry-meta">P{selectedCar.position} · LAP {selectedCar.lap} · {selectedCar.status.toUpperCase()}</span>}
          </div>
          {selectedCar && (
            <div className="telemetry-grid">
              <article><span>SPEED</span><strong>{selectedCar.speedKph}<small> km/h</small></strong></article>
              <article><span>ENGINE</span><strong>{selectedCar.rpm.toLocaleString()}<small> rpm</small></strong></article>
              <article><span>GEAR</span><strong>{selectedCar.gear}</strong></article>
              <article><span>FUEL</span><strong>{selectedCar.fuelPercent}<small>%</small></strong></article>
              <article><span>TYRE TEMP</span><strong>{selectedCar.tyreTempC}<small> °C</small></strong></article>
              <article><span>OIL TEMP</span><strong>{selectedCar.oilTempC}<small> °C</small></strong></article>
              <article><span>LAP TIME</span><strong>{selectedCar.lapTimeSeconds}<small> sec</small></strong></article>
              <article><span>RACE STAGE</span><strong className="telemetry-stage">{selectedCar.raceStage}</strong></article>
            </div>
          )}
          <p className="telemetry-updated">Last updated {new Date(snapshot.generatedAt).toLocaleTimeString()}</p>
        </section>
      )}
      <section className="content-card pulseai-card">
        <div className="card-heading">
          <div><p className="eyebrow">PULSEAI / GEMINI</p><h2>Chat with your assistant</h2></div>
          {chatMessages.length > 0 && (
            <button
              type="button"
              className="row-action-button"
              disabled={busy}
              onClick={() => {
                setChatMessages([]);
                setAssistantError("");
              }}
            >
              New chat
            </button>
          )}
        </div>
        <p className="pulseai-description">Say hello, ask general questions, learn about Fastline, or discuss cars. Messages are sent to Gemini; selected simulated car telemetry is included when available.</p>
        <div className="pulseai-conversation" role="log" aria-live="polite" aria-label="Conversation with PulseAI">
          {chatMessages.length === 0
            ? <p className="pulseai-empty">Hi! I can help with Fastline, cars, racing, or general questions.</p>
            : chatMessages.map((message, index) => (
              <article className={`pulseai-message pulseai-message-${message.role}`} key={`${index}-${message.role}`}>
                <span>{message.role === "user" ? "You" : "PulseAI"}</span>
                <p>{message.content}</p>
              </article>
            ))}
          {busy && <p className="pulseai-thinking" role="status">PulseAI is thinking…</p>}
        </div>
        <form className="pulseai-form" onSubmit={askPulseAI}>
          <label className="sr-only" htmlFor="pulseai-question">Message PulseAI</label>
          <input
            id="pulseai-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength="2000"
            placeholder="Ask anything…"
            disabled={busy}
            required
          />
          <button type="submit" className="button button-dark" disabled={busy || !question.trim()}>{busy ? "Thinking..." : "Send"}</button>
        </form>
        {assistantError && <p className="race-error" role="alert">{assistantError}</p>}
      </section>
    </main>
  );
}

function ProtectedRoute({ children }) {
  const { user, authReady } = useContext(TaskContext);
  if (!authReady) return <div className="api-state">Checking your session...</div>;
  return user ? children : <Navigate to="/login" replace />;
}

function TaskManagerRoute({ children }) {
  const { user } = useContext(TaskContext);
  return canManageTasks(user) ? children : <Navigate to="/tasks" replace />;
}

function NotFoundPage() {
  return <main className="auth-page"><p className="eyebrow">404 / NOT FOUND</p><h1>This page has moved.</h1><p className="section-description">Return to the workspace and find your way from there.</p><Link className="button button-dark" to="/dashboard">Go to overview</Link></main>;
}

function App() {
  const [createdTasks, setCreatedTasks] = useState([]);
  const [teams, setTeams] = useState([]);
  const [taskAssignees, setTaskAssignees] = useState([]);
  const [raceProjects, setRaceProjects] = useState([]);
  const [employeeProfiles, setEmployeeProfiles] = useState([]);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState("");

  async function loadWorkspace(currentUser) {
    const [tasks, loadedTeams, projects, profiles, assignees] = await Promise.all([
      apiRequest("/tasks"),
      apiRequest("/teams"),
      apiRequest("/projects"),
      apiRequest("/employees"),
      canManageTasks(currentUser) ? apiRequest("/tasks/assignees") : Promise.resolve([]),
    ]);
    setCreatedTasks(tasks);
    setTeams(loadedTeams);
    setTaskAssignees(assignees);
    setRaceProjects(projects);
    setEmployeeProfiles(profiles);
  }

  useEffect(() => {
    let active = true;

    async function initializeSession() {
      try {
        const currentUser = await apiRequest("/auth/me");
        if (!active) return;
        setUser(currentUser);
        if (currentUser) {
          await loadWorkspace(currentUser);
        }
      } catch (error) {
        if (active) {
          setApiError(error instanceof Error ? error.message : "Unable to connect to the workspace.");
        }
      } finally {
        if (active) {
          setAuthReady(true);
          setLoading(false);
        }
      }
    }

    initializeSession();
    return () => {
      active = false;
    };
  }, []);

  async function authenticate(path, credentials) {
    setApiError("");
    const authenticatedUser = await apiRequest(path, {
      method: "POST",
      body: JSON.stringify(credentials),
    });
    if (authenticatedUser.approvalStatus === "pending") return authenticatedUser;
    setUser(authenticatedUser);
    setLoading(true);
    try {
      await loadWorkspace(authenticatedUser);
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Unable to load workspace data.");
    } finally {
      setLoading(false);
    }
    return authenticatedUser;
  }

  async function signOut() {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
      setUser(null);
      setCreatedTasks([]);
      setTeams([]);
      setTaskAssignees([]);
      setRaceProjects([]);
      setEmployeeProfiles([]);
      setApiError("");
    } catch (error) {
      setApiError(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  async function mutateResource(path, method, body, onSuccess, fallbackMessage) {
    setApiError("");
    try {
      const result = await apiRequest(path, {
        method,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      onSuccess(result);
      return true;
    } catch (error) {
      setApiError(error instanceof Error ? error.message : fallbackMessage);
      return false;
    }
  }

  const createResource = (path, resource, updateState) =>
    mutateResource(path, "POST", resource, (saved) => {
      updateState((current) => [saved, ...current]);
    }, "Unable to save this item.");

  const updateResource = (path, id, resource, updateState, onUpdated) =>
    mutateResource(`${path}/${id}`, "PATCH", resource, (saved) => {
      updateState((current) => current.map((item) => (item.id === id ? saved : item)));
      if (onUpdated) onUpdated(saved);
    }, "Unable to update this item.");

  const deleteResource = (path, id, updateState) =>
    mutateResource(`${path}/${id}`, "DELETE", undefined, () => {
      updateState((current) => current.filter((item) => item.id !== id));
    }, "Unable to delete this item.");

  const addTask = (task) => createResource("/tasks", task, setCreatedTasks);
  const updateTask = (id, task) => updateResource("/tasks", id, task, setCreatedTasks);
  const deleteTask = (id) => deleteResource("/tasks", id, setCreatedTasks);

  const addTeam = (team) => createResource("/teams", team, setTeams);
  const linkEmployeeAccount = (email, employeeId) =>
    mutateResource(
      "/employees/link",
      "POST",
      { email, employeeId },
      (linked) => setTaskAssignees((current) => current.map((employee) => (
        employee.employeeId === linked.employeeId
          ? { ...employee, linkedAccount: true, email: linked.email }
          : employee
      ))),
      "Unable to link this Employee account.",
    );
  const markEmployeeAccountLinked = (employee) =>
    setTaskAssignees((current) => current.map((assignee) => (
      assignee.employeeId === employee.employeeId
        ? { ...assignee, linkedAccount: true, email: employee.email }
        : assignee
    )));
  const updateTeam = (id, team) => {
    const previousName = teams.find((item) => item.id === id)?.name;
    return updateResource("/teams", id, team, setTeams, (saved) => {
      if (previousName && previousName !== saved.name) {
        setCreatedTasks((current) =>
          current.map((task) => (task.team === previousName ? { ...task, team: saved.name } : task)),
        );
      }
    });
  };
  const deleteTeam = (id) => deleteResource("/teams", id, setTeams);
  const saveEmployeePhoto = (name, photo) =>
    mutateResource(
      `/employees/${encodeURIComponent(name)}/profile-photo`,
      "PUT",
      { photo },
      (saved) => setEmployeeProfiles((current) => current.map((profile) => (profile.name === name ? saved : profile))),
      "Unable to save the employee photo.",
    );

  const addRaceProject = (project) => createResource("/projects", project, setRaceProjects);
  const updateRaceProject = (id, project) => updateResource("/projects", id, project, setRaceProjects);
  const deleteRaceProject = (id) => deleteResource("/projects", id, setRaceProjects);

  return (
    <TaskContext.Provider
      value={{
        tasks: createdTasks,
        addTask,
        updateTask,
        deleteTask,
        teams,
        taskAssignees,
        markEmployeeAccountLinked,
        linkEmployeeAccount,
        employeeProfiles,
        saveEmployeePhoto,
        addTeam,
        updateTeam,
        deleteTeam,
        raceProjects,
        addRaceProject,
        updateRaceProject,
        deleteRaceProject,
        loading,
        apiError,
        setApiError,
        user,
        authReady,
        authenticate,
        signOut,
      }}
    >
      <SiteHeader />
      {loading && <div className="api-state">Connecting to the workspace...</div>}
      {apiError && <p className="api-alert" role="alert">{apiError}</p>}
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<AuthPage isRegister />} />
        <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
        <Route path="/tasks" element={<ProtectedRoute><TasksPage /></ProtectedRoute>} />
        <Route path="/tasks/new" element={<ProtectedRoute><TaskManagerRoute><TaskFormPage /></TaskManagerRoute></ProtectedRoute>} />
        <Route path="/tasks/:id/edit" element={<ProtectedRoute><TaskManagerRoute><TaskFormPage /></TaskManagerRoute></ProtectedRoute>} />
        <Route path="/team" element={<ProtectedRoute><TaskManagerRoute><TeamPage /></TaskManagerRoute></ProtectedRoute>} />
        <Route path="/projects" element={<ProtectedRoute><ProjectsPage /></ProtectedRoute>} />
        <Route path="/race-control" element={<ProtectedRoute><RaceControlPage /></ProtectedRoute>} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <footer className="site-footer"><Logo /><span>© 2026 Fastline · Built for the long run.</span></footer>
    </TaskContext.Provider>
  );
}

export default App;
