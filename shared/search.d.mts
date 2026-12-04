import type { Page, ProductSpace, SearchHit } from '../src/domain/types.ts'
export interface Indexed {
  id: string
  title: string
  page: Page
  text: string
}
export function entries(space: ProductSpace): Indexed[]
export function searchEntries(rows: Indexed[], term: string, limit?: number): SearchHit[]
