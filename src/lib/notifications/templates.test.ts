import { describe, expect, it } from "vitest";
import { renderEmailBody, renderNotificationTemplate, templateCodeForEvent } from "./templates";

describe("notification templates", () => {
  it("maps legacy lifecycle event names to maintained template codes", () => {
    expect(templateCodeForEvent("booking_confirmation")).toBeNull();
    expect(templateCodeForEvent("booking.created")).toBe("booking.created");
    expect(templateCodeForEvent("payment_success")).toBe("payment.confirmed");
    expect(templateCodeForEvent("payment.success")).toBe("payment.confirmed");
    expect(templateCodeForEvent("verification.rejected")).toBe("verification.rejected");
    expect(templateCodeForEvent("message")).toBe("message.received");
    expect(templateCodeForEvent("risk.flag.created")).toBeNull();
  });

  it("renders known values, removes unknown placeholders, and normalizes stored newlines", () => {
    const rendered = renderNotificationTemplate({
      code: "booking.created",
      channel: "email",
      subject: "Booking {{booking_reference}}",
      body_template: "Hello {{guest.first_name}}\\nReference {{booking_reference}} / {{missing}}",
      is_active: true,
    }, { guest: { first_name: "Ada" }, booking_reference: "NL-123" });
    expect(rendered.subject).toBe("Booking NL-123");
    expect(rendered.body).toBe("Hello Ada\nReference NL-123 / ");
  });

  it("escapes email HTML and converts all newline forms to safe line breaks", () => {
    expect(renderEmailBody("<script>alert(1)</script>\r\nSecond line\nThird line"))
      .toBe("&lt;script&gt;alert(1)&lt;/script&gt;<br>Second line<br>Third line");
  });

  it("bounds subject and body output", () => {
    const rendered = renderNotificationTemplate({
      code: "x", channel: "email", subject: "x".repeat(300), body_template: "y".repeat(6000), is_active: true,
    }, {});
    expect(rendered.subject).toHaveLength(200);
    expect(rendered.body).toHaveLength(5000);
  });
});
