/** Address of the customer-facing app, where the pay page lives. */
export function frontendUrl() {
  return process.env.FRONTEND_URL?.trim() || 'http://localhost:3001';
}

/** Address at which gateways and customers' browsers can reach this server. */
export function backendPublicUrl() {
  return process.env.BACKEND_PUBLIC_URL?.trim() || `http://localhost:${process.env.PORT ?? 3000}`;
}
