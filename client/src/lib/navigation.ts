export type AppPath =
  | '/app'
  | '/app/transactions'
  | '/app/faucet'
  | '/login'
  | '/admin'
  | '/admin/users'

type Navigate = (to: AppPath) => void

let navigateImpl: Navigate = (to) => window.location.assign(to)

/** Lets store actions navigate without importing the router (avoids a cycle). */
export const registerNavigate = (navigate: Navigate): void => {
  navigateImpl = navigate
}

export const navigateTo = (to: AppPath): void => {
  if (window.location.pathname !== to) navigateImpl(to)
}
