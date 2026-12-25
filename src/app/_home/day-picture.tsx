import Image, { type StaticImageData } from "next/image";
import { cn } from "@/lib/cn";
import day from "./day.webp";
import dayPhone from "./day-phone.webp";
import marks from "./marks.json";

type Marks = (typeof marks)["day"];
const ORDER = ["buffer", "pause", "now"] as const;
const ALT =
  "Juniper Row's calendar for Thursday, May 14: a column for each of the staff, their bookings in their own colors, lunch breaks, and a line at 11:05 AM.";

function Numbered({
  image,
  at,
  sizes,
  className,
}: {
  image: StaticImageData;
  at: Marks;
  sizes: string;
  className: string;
}) {
  return (
    <div className={cn("relative border border-rule", className)}>
      <Image src={image} alt={ALT} sizes={sizes} className="h-auto w-full" />
      {ORDER.map((key, i) => (
        <span
          key={key}
          aria-hidden="true"
          className="num absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center border border-on-dark bg-ink text-xs font-medium text-on-dark"
          style={{ left: `${at[key].x}%`, top: `${at[key].y}%` }}
        >
          {i + 1}
        </span>
      ))}
    </div>
  );
}

/** A real screenshot (scripts/home-screens.mjs), with numbers where the notes beside it point. */
export function DayPicture() {
  return (
    <>
      <Numbered
        image={day}
        at={marks.day}
        sizes="(min-width: 1280px) 930px, 72vw"
        className="hidden md:block"
      />
      <Numbered image={dayPhone} at={marks["day-phone"]} sizes="100vw" className="md:hidden" />
    </>
  );
}
