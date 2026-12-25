import { Fragment } from "react";

/**
 * Text with email addresses that wraps at the @ or a dot, never mid-word or at a hyphen, unless a
 * single piece is wider than the line. Each piece is an inline-block (atomic, so it only breaks
 * inside when it can't fit), with <wbr> between pieces and plain spaces between words.
 */
export function Address({ text }: { text: string }) {
  const words = text.split(" ");
  return (
    <>
      {words.map((word, w) => (
        <Fragment key={w}>
          {w > 0 ? " " : null}
          {word.split(/(?=[@.])/).map((piece, i) => (
            <Fragment key={i}>
              {i > 0 ? <wbr /> : null}
              <span className="inline-block max-w-full break-words">{piece}</span>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </>
  );
}
