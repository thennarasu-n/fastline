export const employees = ["Employee 01", "Employee 02", "Employee 03", "Employee 04"];
export const employeeIds = Object.freeze({
  "Employee 01": "EMP-001",
  "Employee 02": "EMP-002",
  "Employee 03": "EMP-003",
  "Employee 04": "EMP-004",
});
export const employeeRecords = employees.map((name) => ({ employeeId: employeeIds[name], name }));
export const priorities = ["Low", "Medium", "High"];
export const taskStatuses = ["Pending", "In Progress", "Completed"];
export const raceCars = ["Apex GT-R", "Velocity RS", "Vortex GT", "Striker X"];
export const carConditions = ["Race ready", "Inspection due", "In service", "Out of service"];
export const raceStages = ["Planning", "Practice", "Qualifying", "Race day"];
