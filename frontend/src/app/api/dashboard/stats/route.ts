import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return startOfDay(d);
}

export async function GET() {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const restaurantId = session.user.restaurantId;
  const todayStart = startOfDay(new Date());
  const weekStart = daysAgo(6);
  const monthStart = daysAgo(29);

  const [
    todayOrders,
    weekOrders,
    monthOrders,
    productCount,
    customerCount,
    categoryRows,
    recentOrders,
    topItemsRaw,
  ] = await Promise.all([
    prisma.order.findMany({
      where: { restaurantId, createdAt: { gte: todayStart } },
      select: { total: true, status: true, createdAt: true },
    }),
    prisma.order.findMany({
      where: { restaurantId, createdAt: { gte: weekStart } },
      select: { total: true, createdAt: true },
    }),
    prisma.order.findMany({
      where: { restaurantId, createdAt: { gte: monthStart } },
      select: { total: true, createdAt: true },
    }),
    prisma.menuItem.count({ where: { restaurantId, available: true } }),
    prisma.customer.count({ where: { restaurantId } }),
    prisma.menuCategory.findMany({
      where: { restaurantId },
      select: {
        name: true,
        items: {
          select: {
            orderItems: {
              where: { order: { restaurantId, createdAt: { gte: monthStart } } },
              select: { subtotal: true, quantity: true },
            },
          },
        },
      },
    }),
    prisma.order.findMany({
      where: { restaurantId },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        total: true,
        status: true,
        createdAt: true,
        table: { select: { tableNumber: true } },
      },
    }),
    prisma.orderItem.groupBy({
      by: ["itemName"],
      where: {
        order: { restaurantId, createdAt: { gte: monthStart } },
      },
      _sum: { quantity: true, subtotal: true },
      orderBy: { _sum: { quantity: "desc" } },
      take: 6,
    }),
  ]);

  const sum = (rows: { total: number }[]) => rows.reduce((a, r) => a + r.total, 0);

  const dailySales = Array.from({ length: 7 }, (_, i) => {
    const day = daysAgo(6 - i);
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    const dayOrders = weekOrders.filter((o) => o.createdAt >= day && o.createdAt < next);
    return {
      label: day.toLocaleDateString("en-US", { weekday: "short" }),
      orders: dayOrders.length,
      revenue: sum(dayOrders),
    };
  });

  const categoryPerformance = categoryRows
    .map((cat) => {
      const revenue = cat.items.reduce(
        (acc, item) => acc + item.orderItems.reduce((s, oi) => s + oi.subtotal, 0),
        0
      );
      const qty = cat.items.reduce(
        (acc, item) => acc + item.orderItems.reduce((s, oi) => s + oi.quantity, 0),
        0
      );
      return { name: cat.name, revenue, quantity: qty };
    })
    .filter((c) => c.quantity > 0 || c.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 8);

  return NextResponse.json({
    totals: {
      todayOrders: todayOrders.length,
      todayRevenue: sum(todayOrders),
      weekOrders: weekOrders.length,
      weekRevenue: sum(weekOrders),
      monthOrders: monthOrders.length,
      monthRevenue: sum(monthOrders),
      products: productCount,
      customers: customerCount,
    },
    dailySales,
    categoryPerformance,
    bestSellers: topItemsRaw.map((row) => ({
      name: row.itemName,
      quantity: row._sum.quantity ?? 0,
      revenue: row._sum.subtotal ?? 0,
    })),
    recentTransactions: recentOrders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      total: o.total,
      status: o.status,
      createdAt: o.createdAt.toISOString(),
      tableNumber: o.table.tableNumber,
    })),
  });
}
