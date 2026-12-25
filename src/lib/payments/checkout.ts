// Shared Checkout facts for the pay page.

/**
 * F9.9: Checkout is prefilled, and locked, with a fictional email and phone number, never the
 * ones the visitor typed. 555-01xx numbers are reserved for fiction; a test run found Checkout
 * accepts this US number.
 */
export const DEMO_PREFILL = {
  name: "Demo Client",
  email: "client@example.com",
  contact: "+15125550123",
} as const;

/** The deposit test card that a test run found working (an Indian Visa; USD orders). */
export const DEMO_TEST_CARD = "4100 2800 0000 1007";
