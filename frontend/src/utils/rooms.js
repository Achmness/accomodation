// Shared room setup options shown in the dashboard and on public room cards.
export const ROOM_TYPE_OPTIONS = [
  ["single", "Single room"],
  ["shared", "Shared room"],
  ["bunk", "Bunk bedspace"],
  ["studio", "Studio"],
];

export const roomTypeLabel = (value) =>
  ROOM_TYPE_OPTIONS.find(([key]) => key === value)?.[1] || "";
