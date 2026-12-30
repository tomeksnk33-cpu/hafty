import Link from "next/link";

import { EmptyState, PageHeader } from "@/components/page-header";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { streetCan } from "@/lib/street/access";
import { formatPieces, groupLines, orderProgress, productionNumber, sumPieces } from "@/lib/street/orders";

export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const user = await requireStreetAutonomyUser();
  const canCreate = streetCan(user, "zlecanie");

  const orders = await prisma.streetOrder.findMany({
    orderBy: { createdAt: "desc" },
    include: { lines: { orderBy: { position: "asc" } } },
  });

  return (
    <>
      <PageHeader
        title="Zlecenia produkcyjne"
        subtitle="Co i w ilu sztukach wykonać. Wykonawca dostaje PDF mailem."
        action={
          canCreate ? (
            <Link href="/street-autonomy/zlecenia/nowe" className="btn-primary">
              + Nowe zlecenie
            </Link>
          ) : null
        }
      />

      {orders.length === 0 ? (
        <EmptyState
          title="Nie ma jeszcze żadnego zlecenia"
          hint={canCreate ? "Kreator poprowadzi Cię przez wybór kolekcji, modelu, rozmiarów i ilości." : undefined}
        />
      ) : (
        <ul className="card divide-y divide-line">
          {orders.map((order) => (
            <li key={order.id}>
              <Link
                href={`/street-autonomy/zlecenia/${order.id}`}
                className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 hover:bg-paper"
              >
                <span className="w-20 font-semibold">{productionNumber(order.number)}</span>
                <span className="min-w-0 flex-1 basis-60">
                  <span className="block font-medium break-words">{order.collectionName}</span>
                  <span className="block text-sm break-words text-muted">
                    {groupLines(order.lines)
                      .map((group) => group.modelName)
                      .join(", ")}
                  </span>
                </span>
                <span className="font-medium">{formatPieces(sumPieces(order.lines))}</span>
                <span className="text-sm text-muted">{order.createdAt.toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" })}</span>
                <span className={`text-sm ${orderProgress(order.lines).complete ? "text-muted" : "font-medium"}`}>
                  {orderProgress(order.lines).label}
                </span>
                <span className={`text-sm ${order.sentAt ? "text-muted" : "font-medium text-accent"}`}>
                  {order.sentAt ? "Wysłane" : "Niewysłane"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
