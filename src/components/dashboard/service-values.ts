// The service form's values as text, and a new service's starting values. Kept out of the
// "use client" form module so server pages can read EMPTY_SERVICE as a plain object.

export type ServiceValues = {
  name: string;
  category: string;
  description: string;
  durationMin: string;
  price: string;
  deposit: string;
  bufferBeforeMin: string;
  bufferAfterMin: string;
  sortOrder: string;
  active: boolean;
};

export const EMPTY_SERVICE: ServiceValues = {
  name: "",
  category: "",
  description: "",
  durationMin: "60",
  price: "",
  deposit: "",
  bufferBeforeMin: "0",
  bufferAfterMin: "0",
  sortOrder: "0",
  active: true,
};
