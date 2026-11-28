import type {
  ClassCount,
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
import {
  detectHeaderRow,
  groupRoster,
  headerFor,
  normalizeClass,
  parseRosterRows,
  pickSheet,
  readRoster,
  suggestMapping,
} from "./rosterParse";

const names = [
  "刘紫涵", "康紫涵", "饶笑晗", "马乐", "史梦佳", "聂圆圆", "曹文菁", "张康",
  "邵月如", "李心梦", "王雨桐", "陈知远", "周子墨", "林一诺", "赵思源", "孙嘉禾",
  "吴予安", "郑清和", "何芷晴", "许星野", "沈书宁", "唐可欣", "宋亦然", "韩若溪",
];

type MockSnapshot = { students: Student[]; picks: Pick[]; sessions: Session[] };

type MockClass = ClassSummary & {
  students: Student[];
  picks: Pick[];
  sessions: Session[];
  imports: (ImportRecord & { before: MockSnapshot | null })[];
  sessionSeq: number;
  pickSeq: number;
  importSeq: number;
};

const now = () => new Date().toLocaleString("zh-CN", { hour12: false }).replace(/\//g, "-");

function makeClass(name: string, count: number, id: string, daysAgo: number): MockClass {
  const students: Student[] = names.slice(0, count).map((n, i) => ({
    id: i + 1,
    studentNo: null,
    name: n,
    gender: null,
    groupName: `${Math.floor(i / 6) + 1}组`,
    active: true,
    createdAt: now(),
  }));
  return {
    id,
    name,
    filePath: `C:\\Users\\Lhui\\AppData\\Local\\CallName\\classes\\${name}-${id}.classdb`,
    studentCount: students.length,
    activeCount: students.length,
    updatedAt: now(),
    lastOpenedAt: daysAgo === 0 ? now() : `${daysAgo} 天前`,
    students,
    picks: [],
    sessions: [],
    imports: [],
    sessionSeq: 0,
    pickSeq: 0,
    importSeq: 0,
  };
}

const db: { classes: MockClass[] } = {
  classes: [
    makeClass("25级电商1班", 24, "7f3a2c91", 0),
    makeClass("25级会计班", 12, "2c91a8d4", 2),
  ],
};

function summary(c: MockClass): ClassSummary {
  return {
    id: c.id,
    name: c.name,
    filePath: c.filePath,
    studentCount: c.students.length,
    activeCount: c.students.filter((s) => s.active).length,
    updatedAt: c.updatedAt,
    lastOpenedAt: c.lastOpenedAt,
  };
}

function find(id: string): MockClass {
  const c = db.classes.find((x) => x.id === id);
  if (!c) throw new Error("班级不存在");
  return c;
}

async function mockCall<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  await new Promise((r) => setTimeout(r, 180));
  switch (cmd) {
    case "list_classes":
      return { classes: db.classes.map(summary), problems: [] } as T;
    case "create_class": {
      const name = String(args.name ?? "").trim();
      if (!name) throw new Error("班级名称不能为空");
      const c = makeClass(name, 0, Math.random().toString(16).slice(2, 10), 0);
      db.classes.unshift(c);
      return summary(c) as T;
    }
    case "rename_class": {
      const c = find(String(args.id));
      const name = String(args.name).trim();
      if (db.classes.some((x) => x.id !== c.id && x.name === name)) throw new Error("已有同名班级");
      c.name = name;
      return summary(c) as T;
    }
    case "delete_class": {
      const id = String(args.id);
      db.classes = db.classes.filter((x) => x.id !== id);
      return undefined as T;
    }
    case "open_class": {
      const c = find(String(args.id));
      c.lastOpenedAt = now();
      const open = c.sessions.find((s) => !s.endedAt);
      const picked = open ? c.picks.filter((p) => p.sessionId === open.id) : [];
      const detail: ClassDetail = {
        summary: summary(c),
        students: c.students,
        openSession: open
          ? { session: open, pickedStudentIds: [...new Set(picked.map((p) => p.studentId))], pickCount: picked.length }
          : null,
      };
      return detail as T;
    }
    case "create_student": {
      const c = find(String(args.classId));
      const input = args.student as NewStudent;
      const s: Student = {
        id: Math.max(0, ...c.students.map((x) => x.id)) + 1,
        studentNo: input.studentNo,
        name: input.name,
        gender: input.gender,
        groupName: input.groupName,
        active: true,
        createdAt: now(),
      };
      c.students.push(s);
      return s as T;
    }
    case "update_student": {
      const c = find(String(args.classId));
      const s = c.students.find((x) => x.id === Number(args.id));
      if (!s) throw new Error("学生不存在");
      const input = args.student as NewStudent;
      Object.assign(s, input);
      return s as T;
    }
    case "delete_student": {
      const c = find(String(args.classId));
      const id = Number(args.id);
      const picks = c.picks.filter((p) => p.studentId === id).length;
      if (args.force) {
        c.picks = c.picks.filter((p) => p.studentId !== id);
        c.students = c.students.filter((s) => s.id !== id);
        return { archived: false, forced: true, picks } as T;
      }
      if (picks > 0) {
        const s = c.students.find((x) => x.id === id);
        if (s) s.active = false;
        return { archived: true, forced: false, picks } as T;
      }
      c.students = c.students.filter((s) => s.id !== id);
      return { archived: false, forced: false, picks: 0 } as T;
    }
    case "restore_student": {
      const c = find(String(args.classId));
      const s = c.students.find((x) => x.id === Number(args.id));
      if (!s) throw new Error("学生不存在");
      s.active = true;
      return s as T;
    }
    case "inspect_roster": {
      const fileName = String(args.fileName ?? "名单");
      const bytes = new Uint8Array(args.bytes as number[]);
      const grids = await readRoster(fileName, bytes);
      const grid = pickSheet(grids, (args.sheet as string | null) ?? null);
      const headerRow = detectHeaderRow(grid.rows);
      const header = headerFor(headerRow, grid.rows);
      const mapping =
        (args.mapping as ColumnMapping | null) ?? suggestMapping(header, headerRow !== null);
      const students = parseRosterRows(grid.rows, headerRow, mapping);
      const fallback = ((args.fallbackClass as string | null) ?? "").trim() || null;
      const noClass =
        mapping.className === null ||
        (students.length > 0 && students.every((student) => !student.className));
      const fallbackRequired = noClass && !fallback;
      const groups = groupRoster(students, fallback);
      const classes: ClassCount[] = groups
        .filter((group) => !(fallbackRequired && group.name === "未分班"))
        .map((group) => ({
          name: group.name,
          count: group.rows.length,
          existing: db.classes.some((c) => normalizeClass(c.name) === group.name),
        }));
      const warnings: string[] = [];
      if (headerRow === null) warnings.push("这张表没有表头，已按第一列班级、第二列姓名识别");
      if (noClass) {
        warnings.push(
          fallback
            ? `没有可用的班级列，将全部导入「${fallback}」`
            : "没有可用的班级列，请在导入前填写班级名称",
        );
      }
      const start = headerRow === null ? 0 : headerRow + 1;
      const preview: ImportPreview = {
        fileName,
        sheets: grids.map((g) => g.name),
        sheet: grid.name,
        headerRow,
        header,
        rows: grid.rows
          .slice(start)
          .filter((row) => row.some((cell) => cell.trim()))
          .slice(0, 12),
        totalRows: students.length,
        mapping,
        warnings,
        errors: [],
        classColumnPresent: mapping.className !== null,
        classes,
        fallbackRequired,
      };
      return preview as T;
    }
    case "import_workbook": {
      const fileName = String(args.fileName ?? "名单");
      const bytes = new Uint8Array(args.bytes as number[]);
      const grids = await readRoster(fileName, bytes);
      const grid = pickSheet(grids, (args.sheet as string | null) ?? null);
      const headerRow =
        (args.headerRow as number | null) ?? detectHeaderRow(grid.rows);
      const mapping = args.mapping as ColumnMapping;
      const students = parseRosterRows(grid.rows, headerRow, mapping);
      if (students.length === 0) throw new Error("没有读到有效学生，请检查列映射");
      const fallback = ((args.fallbackClass as string | null) ?? "").trim() || null;
      const groups = groupRoster(students, fallback);
      const warnings: string[] = [];
      const results = groups
        .filter((group) => {
          if (group.name === "未分班") {
            warnings.push("有学生没有班级，已跳过");
            return false;
          }
          return true;
        })
        .map((group) => {
          let c = db.classes.find((x) => normalizeClass(x.name) === group.name);
          const created = !c;
          if (!c) {
            c = makeClass(group.name, 0, Math.random().toString(16).slice(2, 10), 0);
            c.name = group.name;
            db.classes.push(c);
          }
          const target = c;
          const before: MockSnapshot | null = created
            ? null
            : {
                students: target.students.map((s) => ({ ...s })),
                picks: target.picks.map((p) => ({ ...p })),
                sessions: target.sessions.map((s) => ({ ...s })),
              };

          const existing = target.students.map((s) => ({ ...s }));
          const used = new Set<number>();
          let maxId = existing.reduce((max, s) => Math.max(max, s.id), 0);
          let added = 0;
          let updated = 0;
          let archived = 0;
          const next: Student[] = [];

          for (const row of group.rows) {
            const match = existing.find(
              (s) =>
                !used.has(s.id) &&
                ((row.studentNo && s.studentNo === row.studentNo) ||
                  (!row.studentNo && s.name === row.name)),
            );
            if (match) {
              used.add(match.id);
              next.push({
                ...match,
                name: row.name,
                studentNo: row.studentNo,
                gender: row.gender,
                groupName: row.groupName,
                active: true,
              });
              updated += 1;
            } else {
              maxId += 1;
              next.push({
                id: maxId,
                studentNo: row.studentNo,
                name: row.name,
                gender: row.gender,
                groupName: row.groupName,
                active: true,
                createdAt: now(),
              });
              added += 1;
            }
          }

          for (const old of existing) {
            if (used.has(old.id)) continue;
            if (!old.active) {
              next.push(old);
              continue;
            }
            const hasPicks = target.picks.some((pick) => pick.studentId === old.id);
            if (hasPicks) {
              next.push({ ...old, active: false });
              archived += 1;
            }
          }
          target.students = next;
          if (args.clearHistory) {
            target.picks = [];
            target.sessions = [];
          }
          target.updatedAt = now();
          target.imports.unshift({
            id: ++target.importSeq,
            importedAt: now(),
            sourceName: fileName,
            rowsIn: group.rows.length,
            added,
            updated,
            archived,
            skipped: 0,
            snapshotFile: before ? "mock-snapshot" : null,
            canRestore: Boolean(before),
            before,
          });
          return {
            classId: target.id,
            className: target.name,
            filePath: target.filePath,
            created,
            added,
            updated,
            archived,
            skipped: 0,
            snapshotFile: before ? "mock-snapshot" : null,
          };
        });

      if (results.length === 0) throw new Error("没有导入任何班级");
      const report: ImportReport = {
        totalRows: students.length,
        classes: results,
        errors: [],
        warnings,
      };
      return report as T;
    }
    case "list_imports": {
      const c = find(String(args.classId));
      return c.imports.slice(0, Number(args.limit ?? 20)) as T;
    }
    case "restore_import": {
      const c = find(String(args.classId));
      const record = c.imports.find((x) => x.id === Number(args.importId));
      if (!record?.before) throw new Error("这次导入没有快照，无法回滚");
      c.students = record.before.students.map((s) => ({ ...s }));
      c.picks = record.before.picks.map((p) => ({ ...p }));
      c.sessions = record.before.sessions.map((s) => ({ ...s }));
      c.imports = c.imports.filter((x) => x.id < record.id);
      const open = c.sessions.find((s) => !s.endedAt);
      const picked = open ? c.picks.filter((p) => p.sessionId === open.id) : [];
      return {
        summary: summary(c),
        students: c.students,
        openSession: open
          ? { session: open, pickedStudentIds: [...new Set(picked.map((p) => p.studentId))], pickCount: picked.length }
          : null,
      } as T;
    }
    case "ensure_session": {
      const c = find(String(args.classId));
      let s = c.sessions.find((x) => !x.endedAt);
      if (!s) {
        s = { id: ++c.sessionSeq, mode: String(args.mode), startedAt: now(), endedAt: null };
        c.sessions.push(s);
      }
      return s as T;
    }
    case "record_pick": {
      const c = find(String(args.classId));
      const drawId = String(args.drawId);
      const existing = c.picks.find((p) => p.drawId === drawId);
      if (existing) return existing as T;
      const p: Pick = {
        id: ++c.pickSeq,
        sessionId: Number(args.sessionId),
        studentId: Number(args.studentId),
        drawId,
        seq: c.picks.length + 1,
        pickedAt: now(),
      };
      c.picks.push(p);
      return p as T;
    }
    case "undo_last_pick": {
      const c = find(String(args.classId));
      const sessionId = Number(args.sessionId);
      const list = c.picks.filter((p) => p.sessionId === sessionId);
      const last = list[list.length - 1];
      if (!last) return null as T;
      c.picks = c.picks.filter((p) => p.id !== last.id);
      return last as T;
    }
    case "end_session": {
      const c = find(String(args.classId));
      const s = c.sessions.find((x) => x.id === Number(args.sessionId));
      if (!s) throw new Error("轮次不存在");
      s.endedAt = now();
      const picks = c.picks.filter((p) => p.sessionId === s.id);
      const summaryOut: SessionSummary = {
        totalPicks: picks.length,
        uniqueStudents: new Set(picks.map((p) => p.studentId)).size,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
      };
      return summaryOut as T;
    }
    case "get_stats": {
      const c = find(String(args.classId));
      const stats: StudentPickStat[] = c.students
        .filter((s) => s.active)
        .map((s) => {
          const picks = c.picks.filter((p) => p.studentId === s.id);
          return {
            studentId: s.id,
            studentNo: s.studentNo,
            name: s.name,
            picks: picks.length,
            lastPickedAt: picks.length ? picks[picks.length - 1].pickedAt : null,
          };
        })
        .sort((a, b) => a.picks - b.picks || a.name.localeCompare(b.name, "zh"));
      return stats as T;
    }
    case "list_sessions": {
      const c = find(String(args.classId));
      const rows: SessionRow[] = [...c.sessions].reverse().map((s) => {
        const picks = c.picks.filter((p) => p.sessionId === s.id);
        return {
          id: s.id,
          startedAt: s.startedAt,
          endedAt: s.endedAt,
          picks: picks.length,
          uniqueStudents: new Set(picks.map((p) => p.studentId)).size,
        };
      });
      return rows as T;
    }
    case "export_stats":
      return "C:\\Users\\Lhui\\Downloads\\点名记录.xlsx" as T;
    case "backup_now":
      return "C:\\Users\\Lhui\\AppData\\Local\\CallName\\backups\\backup-manual.classdb" as T;
    case "open_data_folder":
      return undefined as T;
    default:
      throw new Error(`Mock 未实现：${cmd}`);
  }
}

export { mockCall };
