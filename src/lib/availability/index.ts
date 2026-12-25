// Public surface of the availability engine (PRD F5). Pure: no database, no clock.
export {
  blockReachDays,
  computeSlots,
  type Slot,
  type SlotQuery,
  type StaffAvailability,
  type StaffBooking,
  type TimeRange,
  type WeeklyRange,
} from "./compute-slots";
export { isoInZone } from "./format";
