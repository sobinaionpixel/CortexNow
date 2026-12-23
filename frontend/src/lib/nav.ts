import {
  LayoutDashboard,
  Building2,
  Users,
  ClipboardCheck,
  Tags,
  Package,
  Boxes,
  Wrench,
  Handshake,
  FileText,
  Wallet,
  ShieldCheck,
  Receipt,
  Mail,
  FileCode,
  Bell,
  BarChart3,
  ScrollText,
  Settings,
  CreditCard,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  matchPath?: string;
}

/** A menu entry that only expands to show its own pages. */
export interface NavGroup {
  label: string;
  icon: LucideIcon;
  children: NavItem[];
  matchPath?: string;
}

export interface NavSection {
  title: string;
  items: (NavItem | NavGroup)[];
  dividerBefore?: boolean;
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [{ label: "Dashboard", href: "/dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Customer Management",
    items: [
      {
        label: "Customers",
        icon: Building2,
        children: [
          { label: "All Customers", href: "/schools", icon: Building2 },
          { label: "Industry Segments", href: "/schools/categories", icon: Tags },
        ],
      },
    ],
  },
  {
    title: "Product Catalog",
    items: [
      {
        label: "Catalog",
        icon: Package,
        matchPath: "/plans",
        children: [
          { label: "Products", href: "/plans?tab=PRODUCT", icon: Boxes },
          { label: "Services", href: "/plans?tab=SERVICE", icon: Wrench },
        ],
      },
    ],
  },
  {
    title: "Subscription Management",
    items: [
      {
        label: "Subscriptions",
        icon: Handshake,
        children: [
          { label: "All Subscribers", href: "/engagements", icon: Handshake },
          { label: "User Counts", href: "/schools/counts", icon: Users },
          { label: "Count Approvals", href: "/schools/counts/approval", icon: ClipboardCheck },
        ],
      },
    ],
  },
  {
    title: "Billing & Payments",
    items: [
      {
        label: "Billing & Payments",
        icon: Wallet,
        children: [
          { label: "Invoices", href: "/invoices", icon: FileText },
          { label: "Payments", href: "/payments/submissions", icon: Wallet },
          { label: "Payment Verification", href: "/payments/verify", icon: ShieldCheck },
          { label: "Receipts", href: "/receipts", icon: Receipt },
          { label: "Payment Reminders", href: "/emails/reminders", icon: Bell },
          { label: "Payment Gateways", href: "/payment-gateways", icon: CreditCard },
        ],
      },
    ],
  },
  {
    title: "Insights",
    items: [{ label: "Reports & Analytics", href: "/reports", icon: BarChart3 }],
  },
  {
    title: "Administration",
    dividerBefore: true,
    items: [
      {
        label: "Administration",
        icon: Settings,
        children: [
          { label: "Email Templates", href: "/emails/templates", icon: FileCode },
          { label: "Email Logs", href: "/emails", icon: Mail },
          { label: "Audit Logs", href: "/audit", icon: ScrollText },
          { label: "Settings", href: "/settings", icon: Settings },
          { label: "Change password", href: "/change-password", icon: ShieldCheck },
          { label: "Staff & Permissions", href: "/staff", icon: Users },
        ],
      },
    ],
  },
];
