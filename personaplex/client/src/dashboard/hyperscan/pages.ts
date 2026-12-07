/* Which view fills which detail page. The views use the pieces in detailViews.ts, so the list of
   them all is kept here, apart from those pieces. */
import type { CellId } from "./cells";
import { TRACE_VIEWS, type View } from "./detailViews";
import { ENCODER_VIEWS } from "./encoderViews";
import { FUSION_VIEWS } from "./fusionViews";

/** A cell without a view still opens a page, which then says only what the cell is. */
export const VIEWS: Partial<Record<CellId, View>> = { ...TRACE_VIEWS, ...FUSION_VIEWS, ...ENCODER_VIEWS };
