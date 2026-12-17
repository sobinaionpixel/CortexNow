import {
  LayoutDashboard,
  Building2,
  Users,
  ClipboardCheck,
  Tags,
  CreditCard,
  Package,
  Boxes,
  Wrench,
  Repeat,
  Handshake,
  IndianRupee,
  CalendarDays,
  FileText,
  FilePlus2,
  FileCheck2,
  Wallet,
  ShieldCheck,
  Receipt,
  Mail,
  FileCode,
  Bell,
  BarChart3,
  ScrollText,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

/** A menu entry that only expands to show its own pages. */
export interface NavGroup {
  label: string;
  icon: LucideIcon;
  children: NavItem[];
}

export interface NavSection {
  title: string;
  items: (NavItem | NavGroup)[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [{ label: "Dashboard", href: "/dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Customer Management",
    items: [
      { label: "All Customers", href: "/schools", icon: Building2 },
      { label: "Industry Segments", href: "/schools/categories", icon: Tags },
      {
        label: "Subscription Management",
        icon: CreditCard,
        children: [
          { label: "User Count Management", href: "/schools/counts", icon: Users },
          { label: "Count Approval", href: "/schools/counts/approval", icon: ClipboardCheck },
        ],
      },
    ],
  },
  {
    title: "Products & Services",
    items: [
      {
        label: "Products & Services",
        icon: Package,
        children: [
          { label: "Products", href: "/plans?group=PRODUCT", icon: Boxes },
          { label: "Services", href: "/plans?group=SERVICE", icon: Wrench },
          { label: "Recurring Offerings", href: "/plans?group=RECURRING_OFFERING", icon: Repeat },
        ],
      },
      { label: "Pricing & Rate Management", href: "/plans/rates", icon: IndianRupee },
      { label: "Effective Dates", href: "/plans/rates/effective-dates", icon: CalendarDays },
      { label: "Subscriptions", href: "/engagements", icon: Handshake },
    ],
  },
  {
    title: "Billing",
    items: [
      { label: "Invoice Management", href: "/invoices", icon: FileText },
      { label: "Generate Proforma Invoice", href: "/invoices/proforma/new", icon: FilePlus2 },
      { label: "Final Invoices", href: "/invoices/final", icon: FileCheck2 },
    ],
  },
  {
    title: "Payments",
    items: [
      { label: "Payment Submissions", href: "/payments/submissions", icon: Wallet },
      { label: "Payment Verification", href: "/payments/verify", icon: ShieldCheck },
      { label: "Receipt Management", href: "/receipts", icon: Receipt },
    ],
  },
  {
    title: "Communication",
    items: [
      { label: "Email Logs", href: "/emails", icon: Mail },
      { label: "Email Templates", href: "/emails/templates", icon: FileCode },
      { label: "Notifications & Reminders", href: "/emails/reminders", icon: Bell },
    ],
  },
  {
    title: "Insights",
    items: [
      { label: "Reports & Analytics", href: "/reports", icon: BarChart3 },
      { label: "Audit Logs", href: "/audit", icon: ScrollText },
    ],
  },
  {
    title: "Configuration",
    items: [{ label: "Application Settings", href: "/settings", icon: Settings }],
  },
];
