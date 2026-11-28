import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";

/** Revenue-bearing statuses (kitchen completed / reported). Excludes cancelled. */
const REVENUE_STATUSES = ["COMPLETED", "REPORTED"] as const;

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function startOfWeek(d: Date) {
  const x = startOfDay(d);
  const day = x.getDay(); // 0 Sun
  const diff = day === 0 ? 6 : day - 1; // Monday start
  x.setDate(x.getDate() - diff);
  return x;
}

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export async function GET() {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const restaurantId = session.user.restaurantId;
  const now = new Date();
  const todayStart = startOfDay(now);
  const weekStart = startOfWeek(now);
  const monthStart = startOfMonth(now);

  const revenueWhere = {
    restaurantId,
    status: { in: [...REVENUE_STATUSES] },
  };

  try {
    const [
      revenueAgg,
      totalOrders,
      productCount,
      customerCount,
      todayAgg,
      weekAgg,
      monthAgg,
      recentOrders,
      topItemsRaw,
      categoryRows,
    ] = await Promise.all([
      prisma.order.aggregate({
        where: revenueWhere,
        _sum: { total: true },
        _count: { _all: true },
      }),
      prisma.order.count({
        where: {
          restaurantId,
          NOT: { status: { in: ["CANCELLED", "REFUNDED"] } },
        },
      }),
      prisma.menuItem.count({ where: { restaurantId } }),
      prisma.customer.count({ where: { restaurantId } }),
      prisma.order.aggregate({
        where: { ...revenueWhere, createdAt: { gte: todayStart } },
        _sum: { total: true },
        _count: { _all: true },
      }),
      prisma.order.aggregate({
        where: { ...revenueWhere, createdAt: { gte: weekStart } },
        _sum: { total: true },
        _count: { _all: true },
      }),
      prisma.order.aggregate({
        where: { ...revenueWhere, createdAt: { gte: monthStart } },
        _sum: { total: true },
        _count: { _all: true },
      }),
      prisma.order.findMany({
        where: {
          restaurantId,
          NOT: { status: { in: ["CANCELLED", "REFUNDED"] } },
        },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: {
          id: true,
          orderNumber: true,
          customerName: true,
          total: true,
          status: true,
          createdAt: true,
          orderType: true,
        },
      }),
      prisma.orderItem.groupBy({
        by: ["itemName"],
        where: {
          order: {
            restaurantId,
            status: { in: [...REVENUE_STATUSES] },
          },
        },
        _sum: { quantity: true, subtotal: true },
        orderBy: { _sum: { quantity: "desc" } },
        take: 5,
      }),
      prisma.orderItem.findMany({
        where: {
          order: {
            restaurantId,
            status: { in: [...REVENUE_STATUSES] },
          },
          menuItemId: { not: null },
        },
        select: {
          quantity: true,
          subtotal: true,
          menuItem: {
            select: {
              category: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    const categoryMap = new Map<string, { id: string; name: string; quantity: number; revenue: number }>();
    for (const row of categoryRows) {
      const cat = row.menuItem?.category;
      if (!cat) continue;
      const prev = categoryMap.get(cat.id) ?? {
        id: cat.id,
        name: cat.name,
        quantity: 0,
        revenue: 0,
      };
      prev.quantity += row.quantity;
      prev.revenue += row.subtotal;
      categoryMap.set(cat.id, prev);
    }

    const categoryPerformance = [...categoryMap.values()]
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    return NextResponse.json({
      totalRevenue: revenueAgg._sum.total ?? 0,
      revenueOrderCount: revenueAgg._count._all,
      totalOrders,
      productCount,
      customerCount,
      today: {
        sales: todayAgg._sum.total ?? 0,
        orders: todayAgg._count._all,
      },
      week: {
        sales: weekAgg._sum.total ?? 0,
        orders: weekAgg._count._all,
      },
      month: {
        sales: monthAgg._sum.total ?? 0,
        orders: monthAgg._count._all,
      },
      recentOrders: recentOrders.map(
        (o: {
          id: string;
          orderNumber: string;
          customerName: string;
          total: number;
          status: string;
          createdAt: Date;
          orderType: string;
        }) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          customerName: o.customerName,
          total: o.total,
          status: o.status,
          createdAt: o.createdAt.toISOString(),
          orderType: o.orderType,
        })
      ),
      bestSellers: topItemsRaw.map(
        (row: {
          itemName: string;
          _sum: { quantity: number | null; subtotal: number | null };
        }) => ({
          name: row.itemName,
          quantity: row._sum.quantity ?? 0,
          revenue: row._sum.subtotal ?? 0,
        })
      ),
      categoryPerformance,
    });
  } catch (e) {
    console.error("[dashboard/stats]", e);
    return NextResponse.json(
      { error: "Could not load dashboard stats." },
      { status: 503 }
    );
  }
}
