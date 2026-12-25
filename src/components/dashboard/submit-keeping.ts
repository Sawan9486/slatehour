import { startTransition, type FormEvent } from "react";

/**
 * Submits a form to a useActionState action without React's automatic reset, so a refused save
 * keeps what was typed (React 19 resets uncontrolled fields after every form action). The
 * pressed button's name and value go with it, as in a normal submit.
 */
export function submitKeeping(dispatch: (form: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const form = new FormData(event.currentTarget, submitter ?? undefined);
    startTransition(() => dispatch(form));
  };
}
