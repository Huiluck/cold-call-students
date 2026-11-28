import { invoke } from "@tauri-apps/api/core";
import type {
  ClassDetail,
  ClassList,
  ClassSummary,
  ColumnMapping,
  DeleteResult,
  ImportPreview,
  ImportRecord,
  ImportReport,
  NewStudent,
  Pick,
  Session,
  SessionRow,
  SessionSummary,
  Student,
  StudentPickStat,
} from "./types";
import { mockCall } from "./mock";

const hasTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (hasTauri) return invoke<T>(cmd, args);
  return mockCall<T>(cmd, args ?? {});
}

export const api = {
  listClasses: () => call<ClassList>("list_classes"),
  createClass: (name: string) => call<ClassSummary>("create_class", { name }),
  renameClass: (id: string, name: string) => call<ClassSummary>("rename_class", { id, name }),
  deleteClass: (id: string) => call<void>("delete_class", { id }),
  openClass: (id: string) => call<ClassDetail>("open_class", { id }),

  createStudent: (classId: string, student: NewStudent) =>
    call<Student>("create_student", { classId, student }),
  updateStudent: (classId: string, id: number, student: NewStudent) =>
    call<Student>("update_student", { classId, id, student }),
  deleteStudent: (classId: string, id: number, force: boolean) =>
    call<DeleteResult>("delete_student", { classId, id, force }),
  restoreStudent: (classId: string, id: number) =>
    call<Student>("restore_student", { classId, id }),

  inspectRoster: (
    fileName: string,
    bytes: number[],
    sheet: string | null,
    fallbackClass: string | null,
    mapping: ColumnMapping | null,
  ) => call<ImportPreview>("inspect_roster", { fileName, bytes, sheet, fallbackClass, mapping }),
  importWorkbook: (
    fileName: string,
    bytes: number[],
    sheet: string | null,
    headerRow: number | null,
    mapping: ColumnMapping,
    fallbackClass: string | null,
    clearHistory: boolean,
  ) =>
    call<ImportReport>("import_workbook", {
      fileName,
      bytes,
      sheet,
      headerRow,
      mapping,
      fallbackClass,
      clearHistory,
    }),

  ensureSession: (classId: string, mode: string) =>
    call<Session>("ensure_session", { classId, mode }),
  recordPick: (classId: string, sessionId: number, studentId: number, drawId: string) =>
    call<Pick>("record_pick", { classId, sessionId, studentId, drawId }),
  undoLastPick: (classId: string, sessionId: number) =>
    call<Pick | null>("undo_last_pick", { classId, sessionId }),
  endSession: (classId: string, sessionId: number) =>
    call<SessionSummary>("end_session", { classId, sessionId }),

  getStats: (classId: string) => call<StudentPickStat[]>("get_stats", { classId }),
  listSessions: (classId: string, limit = 50) =>
    call<SessionRow[]>("list_sessions", { classId, limit }),
  listImports: (classId: string, limit = 20) =>
    call<ImportRecord[]>("list_imports", { classId, limit }),
  restoreImport: (classId: string, importId: number) =>
    call<ClassDetail>("restore_import", { classId, importId }),
  exportStats: (classId: string) => call<string>("export_stats", { classId }),
  backupNow: (classId: string) => call<string>("backup_now", { classId }),
  openDataFolder: () => call<void>("open_data_folder"),
};

export const isTauri = hasTauri;
