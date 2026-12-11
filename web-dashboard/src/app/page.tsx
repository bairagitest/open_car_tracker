import { DashboardClient } from "@/components/DashboardClient";
import { getDashboardTelemetry } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialData = await getDashboardTelemetry();
  return <DashboardClient initialData={initialData} />;
}
