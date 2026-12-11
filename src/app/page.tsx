import { Dashboard } from "@frontend/components/dashboard";

export default function HomePage() {
  const today = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  return <Dashboard today={today} />;
}
