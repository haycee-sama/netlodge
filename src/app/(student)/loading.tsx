import { NetLodgeLoader } from "@/components/shared/netlodge-loader";
import { sanitizeError } from "@/lib/utils/error-sanitize";

export default function Loading() {
  return <NetLodgeLoader size={96} fullscreen label="Loading dashboard" />;
}
