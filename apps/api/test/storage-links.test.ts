/** The reviewer's "view" must open in the browser; "download" must save (S3/MinIO signed links in staging/production). */
import { describe, expect, it } from "vitest";
import { S3Storage } from "../src/integrations/providers.js";

describe("signed document links", () => {
  const s3 = new S3Storage({ endpoint: "https://files.example.ir", region: "us-east-1", bucket: "docs", accessKeyId: "k", secretAccessKey: "s" });
  it("view is inline with the file's type; download is an attachment", async () => {
    const view = new URL(await s3.presignGet("org/1/doc", "صورت مالی ۱۴۰۴.pdf", 300, { disposition: "inline", mime: "application/pdf" }));
    expect(view.searchParams.get("response-content-disposition")).toMatch(/^inline; filename\*=UTF-8''/);
    expect(view.searchParams.get("response-content-type")).toBe("application/pdf");
    const dl = new URL(await s3.presignGet("org/1/doc", "a.pdf", 300));
    expect(dl.searchParams.get("response-content-disposition")).toMatch(/^attachment;/);
    expect(view.searchParams.get("X-Amz-Expires")).toBe("300");
  });
});
