export type ViewMode = 'timeline' | 'event' | 'map' | 'character'
export type LibraryTab = 'person' | 'event' | 'location'

export interface Point2 {
  x: number
  y: number
}

export interface PersonItem {
  id: string
  name: string
  role: string
  identity: string
  faction: string
  description: string
  color: string
  /** Optional avatar image as a data URL */
  avatar: string | null
  /** Standalone block position on the event-line canvas; null = not placed there */
  eventLine: Point2 | null
  /** Manual lane height override in character-line chart; null = default layout */
  chartY: number | null
}

export interface Participant {
  id: string
  personId: string
  /** Independent per-event content: what this person did in this event */
  note: string
}

export interface EventItem {
  id: string
  name: string
  description: string
  timePointId: string | null
  locationId: string | null
  /** Optional background image as a data URL */
  bgImage: string | null
  /** Event theme color: colors this event's outgoing links, and its box when there is no bgImage */
  color: string
  participants: Participant[]
  eventLine: {
    x: number
    y: number
    width: number
    height: number
  }
}

export interface LocationItem {
  id: string
  name: string
  description: string
  eventLine: Point2 | null
  map: {
    x: number
    y: number
    width: number
    height: number
  }
}

export interface TimePoint {
  id: string
  name: string
  value: number | null
  /** Distance to the previous time point in content pixels; null = automatic */
  gapBefore: number | null
}

export interface ResolvedTimePoint extends TimePoint {
  /** Resolved horizontal position in content pixels (first point = 0) */
  x: number
  gap: number
}

/** Causal link: output port of `from` -> input port of `to` */
export interface EventLink {
  id: string
  from: string
  to: string
}

export interface NovelContent {
  persons: PersonItem[]
  events: EventItem[]
  locations: LocationItem[]
  timePoints: TimePoint[]
  roles: string[]
  links: EventLink[]
}

export interface MapImage {
  dataUrl: string
  width: number
  height: number
  fileName: string
}

export interface Novel {
  id: string
  title: string
  content: NovelContent
  mapImage: MapImage | null
  createdAt: number
  updatedAt: number
}

export type Selection =
  | { kind: 'person'; id: string }
  | { kind: 'event'; id: string }
  | { kind: 'location'; id: string }
  | { kind: 'participant'; eventId: string; id: string }
  | { kind: 'timePoint'; id: string }
  | { kind: 'link'; id: string }

export type ClipboardData = { sourceNovelId: string } & (
  | { kind: 'person'; item: PersonItem }
  | { kind: 'event'; item: EventItem }
  | { kind: 'location'; item: LocationItem }
  | { kind: 'timePoint'; item: TimePoint }
)

export interface ExportBundle {
  format: 'watervein'
  version: 1
  exportedAt: string
  novels: Novel[]
}

export interface ToastItem {
  id: number
  text: string
}
