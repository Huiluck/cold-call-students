export interface ClassSummary {
  id: string;
  name: string;
  filePath: string;
  studentCount: number;
  activeCount: number;
  updatedAt: string;
  lastOpenedAt: string | null;
}

export interface ClassProblem {
  filePath: string;
  message: string;
}

export interface ClassList {
  classes: ClassSummary[];
  problems: ClassProblem[];
}

export interface Student {
  id: number;
  studentNo: string | null;
  name: string;
  gender: string | null;
  groupName: string | null;
  active: boolean;
  createdAt: string;
}

export interface NewStudent {
  studentNo: string | null;
  name: string;
  gender: string | null;
  groupName: string | null;
}

export interface DeleteResult {
  archived: boolean;
  forced: boolean;
  picks: number;
}

export interface Session {
  id: number;
  mode: string;
  startedAt: string;
  endedAt: string | null;
}

export interface OpenSession {
  session: Session;
  pickedStudentIds: number[];
  pickCount: number;
}

export interface Pick {
  id: number;
  sessionId: number;
  studentId: number;
  drawId: string;
  seq: number;
  pickedAt: string;
}

export interface SessionSummary {
  totalPicks: number;
  uniqueStudents: number;
  startedAt: string;
  endedAt: string;
}

export interface ClassDetail {
  summary: ClassSummary;
  students: Student[];
  openSession: OpenSession | null;
}

export interface ColumnMapping {
  className: number | null;
  name: number | null;
  studentNo: number | null;
  gender: number | null;
  groupName: number | null;
}

export interface RowError {
  row: number;
  message: string;
}

export interface ClassCount {
  name: string;
  count: number;
  existing: boolean;
}

export interface ImportPreview {
  fileName: string;
  sheets: string[];
  sheet: string;
  headerRow: number | null;
  header: string[];
  rows: string[][];
  totalRows: number;
  mapping: ColumnMapping;
  warnings: string[];
  errors: RowError[];
  classColumnPresent: boolean;
  classes: ClassCount[];
  fallbackRequired: boolean;
}

export interface ImportClassResult {
  classId: string;
  className: string;
  filePath: string;
  created: boolean;
  added: number;
  updated: number;
  archived: number;
  skipped: number;
  snapshotFile: string | null;
}

export interface ImportReport {
  totalRows: number;
  classes: ImportClassResult[];
  errors: RowError[];
  warnings: string[];
}

export interface ImportRecord {
  id: number;
  importedAt: string;
  sourceName: string;
  rowsIn: number;
  added: number;
  updated: number;
  archived: number;
  skipped: number;
  snapshotFile: string | null;
  canRestore: boolean;
}

export interface StudentPickStat {
  studentId: number;
  studentNo: string | null;
  name: string;
  picks: number;
  lastPickedAt: string | null;
}

export interface SessionRow {
  id: number;
  startedAt: string;
  endedAt: string | null;
  picks: number;
  uniqueStudents: number;
}
