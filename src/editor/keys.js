// sessionStorage keys shared by the editor bootstrap and app (a session survives rebakes and dev-server reloads).
export const DRAFT_KEY = 'gw.editor.draft';   // working layout (JSON)
export const BASE_KEY = 'gw.editor.base';     // formatted text of the saved layout the draft started from
export const STATE_KEY = 'gw.editor.state';   // selection, toggles, undo / redo history, pending toast
export const CAM_KEY = 'gw.editor.cam';       // camera (written often, kept small)
