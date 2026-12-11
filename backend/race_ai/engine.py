def analyze(question, telemetry):
    """Return local, rule-based race insights from a simulated telemetry snapshot."""
    if not isinstance(question, str) or not question.strip() or len(question) > 300:
        raise ValueError("Provide a question between 1 and 300 characters.")
    if not isinstance(telemetry, dict):
        raise ValueError("Telemetry must be an object.")

    numeric_fields = (
        "lap", "position", "speedKph", "rpm", "gear",
        "fuelPercent", "tyreTempC", "oilTempC", "lapTimeSeconds",
    )
    values = {}
    for field in numeric_fields:
        value = telemetry.get(field)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"Telemetry field '{field}' must be numeric.")
        values[field] = value

    if not 0 <= values["fuelPercent"] <= 100:
        raise ValueError("Fuel percentage must be between 0 and 100.")
    if not 0 <= values["speedKph"] <= 500 or not 0 <= values["rpm"] <= 20000:
        raise ValueError("Speed or engine RPM is outside the supported range.")

    car_name = telemetry.get("name")
    if not isinstance(car_name, str) or not car_name.strip():
        raise ValueError("Telemetry must include the car name.")

    recommendations = []
    if values["fuelPercent"] <= 20:
        recommendations.append({
            "priority": "high",
            "text": "Fuel is low. Plan a pit stop before the next stint.",
        })
    if values["tyreTempC"] >= 100:
        recommendations.append({
            "priority": "medium",
            "text": "Tyres are running hot. Consider a smoother driving line to manage temperature.",
        })
    if values["oilTempC"] >= 115:
        recommendations.append({
            "priority": "high",
            "text": "Oil temperature is elevated. Ask the crew to inspect cooling at the next safe opportunity.",
        })
    if values["rpm"] >= 8500:
        recommendations.append({
            "priority": "medium",
            "text": "Engine RPM is high. Consider short-shifting to reduce engine load.",
        })
    if not recommendations:
        recommendations.append({
            "priority": "low",
            "text": "No configured telemetry thresholds are currently exceeded. Continue monitoring the next lap.",
        })

    status = telemetry.get("status", "Unknown")
    summary = (
        f"{car_name.strip()} is {status.lower()} on lap {int(values['lap'])}, "
        f"currently in P{int(values['position'])} at {int(values['speedKph'])} km/h "
        f"with {int(values['fuelPercent'])}% fuel."
    )
    return {
        "assistant": "PulseAI",
        "mode": "local-rule-engine",
        "question": question.strip(),
        "summary": summary,
        "recommendations": recommendations,
    }
