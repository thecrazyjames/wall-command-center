const filesUrl = 'https://www.googleapis.com/drive/v3/files'
export const driveReadScope = 'https://www.googleapis.com/auth/drive.readonly'

export type GoogleFetch = (url: string, init?: RequestInit) => Promise<Response>
export type DrivePhotoAccess = { connected: () => boolean; fetch: GoogleFetch }

type DriveFile = {
  id: string
  name: string
  mimeType: string
  modifiedTime: string
  size?: string
  version: string
  parents?: string[]
  trashed?: boolean
}

export function isDriveId(value: string) {
  return /^[A-Za-z0-9_-]+$/.test(value)
}

export function driveFolderRequest(folder: string) {
  return filesUrl + '/' + encodeURIComponent(folder) + '?fields=mimeType,trashed&supportsAllDrives=true'
}

export async function isDriveFolder(response: Response) {
  if (!response.ok) return false
  const data = await response.json() as Pick<DriveFile, 'mimeType' | 'trashed'>
  return data.mimeType === 'application/vnd.google-apps.folder' && !data.trashed
}

export async function driveFolderProblem(response: Response) {
  if (response.status === 403) {
    const data = await response.clone().json().catch(() => null) as
      { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[] } } | null
    if (data?.error?.errors?.some(error => error.reason === 'accessNotConfigured') ||
      data?.error?.details?.some(detail => detail.reason === 'SERVICE_DISABLED')) return 'drive-api'
  }
  return await isDriveFolder(response) ? undefined : 'drive-folder'
}

export async function listDrivePhotos(fetchGoogle: GoogleFetch, folder: string) {
  const init = { signal: AbortSignal.timeout(10_000) }
  if (!await isDriveFolder(await fetchGoogle(driveFolderRequest(folder), init))) throw new Error('Drive folder unavailable')
  const query = new URLSearchParams({
    q: "'" + folder + "' in parents and trashed = false",
    spaces: 'drive', pageSize: '100', orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
    fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,size,version,parents)',
  })
  const files: DriveFile[] = []
  for (;;) {
    const response = await fetchGoogle(filesUrl + '?' + query, init)
    if (!response.ok) throw new Error('Drive could not list the photo folder')
    const data = await response.json() as { files?: DriveFile[]; nextPageToken?: string }
    for (const file of data.files ?? []) {
      if (isDriveId(file.id) && file.parents?.includes(folder)) files.push(file)
    }
    if (!data.nextPageToken) return files
    query.set('pageToken', data.nextPageToken)
  }
}

export async function drivePhotoIsCurrent(fetchGoogle: GoogleFetch, folder: string, id: string, version: string) {
  const response = await fetchGoogle(filesUrl + '/' + encodeURIComponent(id) + '?fields=parents,trashed,version&supportsAllDrives=true')
  if (!response.ok) return false
  const file = await response.json() as Pick<DriveFile, 'parents' | 'trashed' | 'version'>
  return !file.trashed && file.version === version && Boolean(file.parents?.includes(folder))
}

export async function drivePhotoMedia(fetchGoogle: GoogleFetch, id: string, signal: AbortSignal) {
  const response = await fetchGoogle(filesUrl + '/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', { signal })
  if (!response.ok || !response.body) throw new Error('Drive photo unavailable')
  return response.body
}
