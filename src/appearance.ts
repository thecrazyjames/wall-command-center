const favorites = {
  star: ['⭐', 'Star'], party: ['🎉', 'Party'], cake: ['🎂', 'Cake'], ball: ['⚽', 'Soccer ball'],
  book: ['📚', 'Books'], music: ['🎵', 'Music'], art: ['🎨', 'Art'], rocket: ['🚀', 'Rocket'],
  dinosaur: ['🦖', 'Dinosaur'], movie: ['🍿', 'Movie night'], treasure: ['🏆', 'Trophy'], heart: ['💛', 'Heart'],
} as const

const home = {
  broom: ['🧹', 'Cleaning'], laundry: ['🧺', 'Laundry'], cart: ['🛒', 'Shopping'],
  cooking: ['🍳', 'Cooking'], pet: ['🐾', 'Pet care'], tools: ['🛠️', 'Repairs'], water: ['💧', 'Water'],
  plant: ['🪴', 'Plants'],
} as const
const school = {
  pencil: ['✏️', 'Homework'], backpack: ['🎒', 'Backpack'], laptop: ['💻', 'Computer'],
  calendar: ['📅', 'Calendar'], envelope: ['✉️', 'Mail'], paperclip: ['📎', 'Paperwork'],
  science: ['🔬', 'Science'], alarm: ['⏰', 'Alarm'],
} as const
const activities = {
  bike: ['🚲', 'Bike ride'], basketball: ['🏀', 'Basketball'], swimming: ['🏊', 'Swimming'],
  game: ['🎮', 'Video game'], puzzle: ['🧩', 'Puzzle'], gift: ['🎁', 'Gift'],
  headphones: ['🎧', 'Headphones'], travel: ['🧳', 'Travel'],
} as const
export const icons = { ...favorites, ...home, ...school, ...activities }
type Icon = keyof typeof icons
export const iconGroups = {
  Favorites: Object.keys(favorites) as Icon[],
  Home: Object.keys(home) as Icon[],
  School: Object.keys(school) as Icon[],
  Activities: Object.keys(activities) as Icon[],
}

const sharedStyles = {
  confetti: 'Confetti',
  starlight: 'Starlight',
  rainbow: 'Rainbow',
  garden: 'Garden',
} as const
export const styles = {
  ...sharedStyles,
  ocean: 'Ocean',
  sunrise: 'Sunrise',
  quilt: 'Quilt',
  circuit: 'Circuit',
  aurora: 'Aurora',
  floral: 'Wildflowers',
} as const
type Style = keyof typeof styles
export const sharedStyleKeys = Object.keys(sharedStyles) as Style[]
export const taskStyleKeys = Object.keys(styles) as Style[]

export type Appearance = { icon?: Icon; style?: Style }

function known<K extends string>(value: unknown, options: Record<K, unknown>): value is K {
  return typeof value === 'string' && Object.hasOwn(options, value)
}

export function appearanceFrom(icon: unknown, style: unknown): Appearance | undefined {
  const appearance = { icon: known(icon, icons) ? icon : undefined, style: known(style, styles) ? style : undefined }
  return appearance.icon || appearance.style ? appearance : undefined
}

export function validAppearance(value: unknown): value is Appearance | undefined {
  if (value === undefined) return true
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { icon, style } = value as Record<string, unknown>
  return (icon === undefined || known(icon, icons)) && (style === undefined || known(style, styles)) &&
    Object.keys(value).every(key => key === 'icon' || key === 'style')
}

export function readAppearance(data: FormData) {
  return appearanceFrom(data.get('appearance-icon'), data.get('appearance-style'))
}
