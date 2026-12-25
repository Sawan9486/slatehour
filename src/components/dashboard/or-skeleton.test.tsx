import { isValidElement } from "react";
import { orSkeleton } from "./or-skeleton";

const later = <T,>(value: T, ms: number) => new Promise<T>((r) => setTimeout(() => r(value), ms));

describe("orSkeleton", () => {
  it("sends quick content whole, with no skeleton", async () => {
    expect(await orSkeleton(Promise.resolve("content"), "grey", 50)).toBe("content");
  });
  it("sends the skeleton first when the content is slow", async () => {
    const out = await orSkeleton(later("content", 80), "grey", 10);
    expect(isValidElement(out) && (out.props as { fallback: string }).fallback).toBe("grey");
  });
  it("lets a quick failure be the page's own", async () => {
    await expect(orSkeleton(Promise.reject(new Error("gone")), "grey", 50)).rejects.toThrow("gone");
  });
});
