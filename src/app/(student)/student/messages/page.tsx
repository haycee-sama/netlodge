import { MessagingPage } from "@/components/shared/messaging-page";
import { sanitizeError } from "@/lib/utils/error-sanitize";

export default function StudentMessagesPage() {
  return <MessagingPage role="student" />;
}
