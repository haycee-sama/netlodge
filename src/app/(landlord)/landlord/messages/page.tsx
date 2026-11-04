import { MessagingPage } from "@/components/shared/messaging-page";
import { sanitizeError } from "@/lib/utils/error-sanitize";

export default function LandlordMessagesPage() {
  return <MessagingPage role="landlord" />;
}
