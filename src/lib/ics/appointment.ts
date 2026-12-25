// appointment.ics for the confirmed, changed and canceled emails (PRD F10.3, F8.5), built with
// the `ics` package: RFC 5545 text escaping, CRLF line ends, lines folded at 75 octets.
//
// One booking is one calendar event for its whole life: UID {bookingId}@slatehour, SEQUENCE
// from bookings.ics_sequence (raised on each reschedule), times in UTC. Confirmed and changed
// emails carry METHOD:REQUEST, so a calendar that already has the event updates it; a
// cancellation carries METHOD:CANCEL with STATUS:CANCELLED. DTSTAMP is the time the email was
// made, passed in, so the same input always gives the same bytes.

import { createEvent } from "ics";

export type AppointmentIcsInput = {
  bookingId: string;
  sequence: number;
  method: "REQUEST" | "CANCEL";
  start: Date;
  end: Date;
  /** "Balayage at Juniper Row Salon". */
  summary: string;
  description: string;
  location: string;
  organizer: { name: string; email: string };
  attendee: { name: string; email: string };
  stamp: Date;
};

export function appointmentUid(bookingId: string): string {
  return `${bookingId}@slatehour`;
}

export function appointmentIcs(input: AppointmentIcsInput): string {
  const { error, value } = createEvent({
    productId: "-//Slatehour//Appointments//EN",
    method: input.method,
    uid: appointmentUid(input.bookingId),
    sequence: input.sequence,
    timestamp: input.stamp.getTime(),
    start: input.start.getTime(),
    startInputType: "utc",
    startOutputType: "utc",
    end: input.end.getTime(),
    endInputType: "utc",
    endOutputType: "utc",
    title: input.summary,
    description: input.description,
    location: input.location,
    status: input.method === "CANCEL" ? "CANCELLED" : "CONFIRMED",
    organizer: input.organizer,
    attendees: [
      {
        name: input.attendee.name,
        email: input.attendee.email,
        rsvp: false,
        partstat: input.method === "CANCEL" ? "DECLINED" : "ACCEPTED",
        role: "REQ-PARTICIPANT",
      },
    ],
  });
  if (error || !value) throw error ?? new Error("Could not build appointment.ics");
  return value;
}
