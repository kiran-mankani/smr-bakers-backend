import User from "../models/User.js";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import ApiError from "../utils/ApiError.js";
import {
  ORDER_STATUS,
  PAYMENT_STATUS,
  STOCK_RELEASED_STATUSES,
  USER_ROLES,
} from "../constants/index.js";
import {
  escapeRegex,
  isValidObjectId,
  parsePagination,
  buildPagination,
  qs,
} from "../utils/helpers.js";
import { revokeAllUserTokens } from "../utils/tokenUtils.js";

/* Revenue = money actually received on orders that weren't cancelled/returned */
const REVENUE_MATCH = {
  "payment.status": PAYMENT_STATUS.PAID,
  orderStatus: { $nin: STOCK_RELEASED_STATUSES },
};

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

export const getAdminDashboardStats = async () => {
  const today = startOfToday();

  const [
    totalCustomers,
    newCustomersToday,
    totalProducts,
    activeProducts,
    outOfStockProducts,
    lowStockProducts,
    orderStatusAgg,
    revenueAgg,
    todayAgg,
    pendingRefunds,
    recentOrders,
    topProductsAgg,
  ] = await Promise.all([
    User.countDocuments({ role: USER_ROLES.CUSTOMER, deletedAt: null }),
    User.countDocuments({ role: USER_ROLES.CUSTOMER, deletedAt: null, createdAt: { $gte: today } }),
    Product.countDocuments(),
    Product.countDocuments({ status: "active" }),
    Product.countDocuments({ stock: { $lte: 0 } }),
    Product.countDocuments({ stock: { $gt: 0 }, $expr: { $lte: ["$stock", "$lowStockThreshold"] } }),
    Order.aggregate([{ $group: { _id: "$orderStatus", count: { $sum: 1 } } }]),
    Order.aggregate([{ $match: REVENUE_MATCH }, { $group: { _id: null, total: { $sum: "$total" } } }]),
    Order.aggregate([
      { $match: { createdAt: { $gte: today }, orderStatus: { $ne: ORDER_STATUS.CANCELLED } } },
      { $group: { _id: null, orders: { $sum: 1 }, amount: { $sum: "$total" } } },
    ]),
    Order.countDocuments({ "payment.status": PAYMENT_STATUS.REFUND_PENDING }),
    Order.find().sort({ createdAt: -1 }).limit(8).populate("userId", "name email").lean(),
    Order.aggregate([
      { $match: { orderStatus: { $nin: STOCK_RELEASED_STATUSES } } },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.productId",
          name: { $first: "$items.productName" },
          image: { $first: "$items.image" },
          quantity: { $sum: "$items.quantity" },
          revenue: { $sum: "$items.subtotal" },
        },
      },
      { $sort: { quantity: -1 } },
      { $limit: 5 },
    ]),
  ]);

  const orderCounts = Object.fromEntries(Object.values(ORDER_STATUS).map((s) => [s, 0]));
  orderStatusAgg.forEach((r) => {
    if (r._id in orderCounts) orderCounts[r._id] = r.count;
  });

  return {
    totals: {
      customers: totalCustomers,
      newCustomersToday,
      products: totalProducts,
      activeProducts,
      outOfStockProducts,
      lowStockProducts,
      orders: Object.values(orderCounts).reduce((a, b) => a + b, 0),
      orderCounts,
      revenue: +(revenueAgg[0]?.total || 0).toFixed(2),
      todayOrders: todayAgg[0]?.orders || 0,
      todaySales: +(todayAgg[0]?.amount || 0).toFixed(2),
      pendingRefunds,
    },
    recentOrders,
    topProducts: topProductsAgg.map((t) => ({
      productId: t._id,
      name: t.name,
      image: t.image,
      quantity: t.quantity,
      revenue: +t.revenue.toFixed(2),
    })),
  };
};

/* Sales chart data: ?from=2025-01-01&to=2025-01-31&groupBy=day|month */
export const getSalesReport = async (query = {}) => {
  const to = qs(query.to) && !isNaN(Date.parse(qs(query.to))) ? new Date(qs(query.to)) : new Date();
  const from =
    qs(query.from) && !isNaN(Date.parse(qs(query.from)))
      ? new Date(qs(query.from))
      : new Date(to.getTime() - 29 * 24 * 60 * 60 * 1000);
  const format = qs(query.groupBy) === "month" ? "%Y-%m" : "%Y-%m-%d";

  const rows = await Order.aggregate([
    { $match: { createdAt: { $gte: from, $lte: to }, orderStatus: { $ne: ORDER_STATUS.CANCELLED } } },
    {
      $group: {
        _id: { $dateToString: { format, date: "$createdAt", timezone: "Asia/Karachi" } },
        orders: { $sum: 1 },
        sales: { $sum: "$total" },
        paid: { $sum: { $cond: [{ $eq: ["$payment.status", PAYMENT_STATUS.PAID] }, "$total", 0] } },
        items: { $sum: { $sum: "$items.quantity" } },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  return {
    from,
    to,
    groupBy: format === "%Y-%m" ? "month" : "day",
    rows: rows.map((r) => ({
      period: r._id,
      orders: r.orders,
      items: r.items,
      sales: +r.sales.toFixed(2),
      paid: +r.paid.toFixed(2),
    })),
  };
};

/* ============================ Users ============================ */

export const listUsers = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20 });
  const filter = { deletedAt: null }; // deleted accounts are anonymous stubs, not customers

  const role = qs(query.role);
  if (Object.values(USER_ROLES).includes(role)) filter.role = role;
  if (qs(query.status) === "blocked") filter.isActive = false;
  if (qs(query.status) === "active") filter.isActive = true;

  const search = qs(query.search);
  if (search) {
    const rx = { $regex: escapeRegex(search), $options: "i" };
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
  }

  const [total, users] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
  ]);

  return { items: users.map((u) => u.toSafeObject()), pagination: buildPagination(page, limit, total) };
};

export const getUserById = async (id) => {
  if (!isValidObjectId(String(id))) throw new ApiError(400, "Invalid user id");
  const user = await User.findById(id);
  if (!user) throw new ApiError(404, "User not found");

  const [stats] = await Order.aggregate([
    { $match: { userId: user._id } },
    {
      $group: {
        _id: null,
        orders: { $sum: 1 },
        cancelled: { $sum: { $cond: [{ $eq: ["$orderStatus", ORDER_STATUS.CANCELLED] }, 1, 0] } },
        spent: { $sum: { $cond: [{ $eq: ["$payment.status", PAYMENT_STATUS.PAID] }, "$total", 0] } },
        lastOrderAt: { $max: "$createdAt" },
      },
    },
  ]);

  return {
    ...user.toSafeObject(),
    stats: {
      orders: stats?.orders || 0,
      cancelled: stats?.cancelled || 0,
      totalSpent: +(stats?.spent || 0).toFixed(2),
      lastOrderAt: stats?.lastOrderAt || null,
    },
  };
};

export const setUserBlocked = async (id, blocked, reason = "", adminId) => {
  if (!isValidObjectId(String(id))) throw new ApiError(400, "Invalid user id");
  if (String(id) === String(adminId)) throw new ApiError(400, "You cannot block your own account");

  const user = await User.findById(id);
  if (!user) throw new ApiError(404, "User not found");
  if (user.role === USER_ROLES.ADMIN) throw new ApiError(400, "Admins cannot be blocked from here");

  user.isActive = !blocked;
  user.blockedReason = blocked ? reason : "";
  await user.save();
  if (blocked) await revokeAllUserTokens(user._id);

  return user.toSafeObject();
};
