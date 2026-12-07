export function Spinner() {
  return <span className="loading-spinner" aria-hidden="true" />
}

export function LoadingStatus({ label }: { label: string }) {
  return <p className="loading-status" role="status"><Spinner />{label}</p>
}
