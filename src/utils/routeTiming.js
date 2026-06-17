function timeToMinutes(timeString) {
  const [hours, minutes] = String(timeString).split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes) {
  const normalized = ((totalMinutes % (24 * 60)) + (24 * 60)) % (24 * 60);
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00`;
}

export function addMinutesToTime(timeString, minutesToAdd) {
  const minutes = timeToMinutes(timeString);
  return minutesToTime(minutes + minutesToAdd);
}

export function diffMinutesBetweenTimes(baseTime, actualTime) {
  const base = timeToMinutes(baseTime);
  const actual = timeToMinutes(actualTime);
  return actual - base;
}

export function timestampToTimeString(dateValue) {
  const date = new Date(dateValue);

  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");

  return `${hours}:${minutes}:${seconds}`;
}