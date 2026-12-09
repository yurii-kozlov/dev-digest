import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile } from "@devdigest/shared";
import shell from "../../../../messages/en/shell.json";
import type { DiffCommentApi } from "../comments";
import type { DiffFindingApi } from "../findings";
import { FileCard } from "./FileCard";

afterEach(cleanup);

const FILE: PrFile = {
  path: "src/config.ts",
  additions: 2,
  deletions: 1,
  // new-side lines: 1 (ctx), 2 (+b = 3), 3 (+c = 4)
  patch: "@@ -1,2 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n+const c = 4;",
};

function finding(id: string, severity: FindingRecord["severity"], start_line: number): FindingRecord {
  return {
    id,
    severity,
    category: "bug",
    title: `title-${id}`,
    file: FILE.path,
    start_line,
    end_line: start_line,
    rationale: "r",
    confidence: 0.9,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  };
}

function api(list: FindingRecord[], lines = list.map((f) => f.start_line)): DiffFindingApi {
  return {
    findingLinesByPath: new Map(lines.length ? [[FILE.path, lines]] : []),
    findingsByPath: new Map(list.length ? [[FILE.path, list]] : []),
    renderFinding: (f) => <div data-testid={`card-${f.id}`}>{f.title}</div>,
  };
}

const COMMENTS: DiffCommentApi = {
  // 5 comments so the counter text can't be confused with a line number (1-3)
  comments: Array.from(
    { length: 5 },
    (_, i) =>
      ({ id: `c${i}`, path: FILE.path, line: 2, side: "RIGHT", body: "hi" }) as unknown as DiffCommentApi["comments"][number],
  ),
  canComment: false,
  showComments: false,
  posting: false,
  onSubmit: async () => {
    throw new Error("unused");
  },
};

function renderCard(findings?: DiffFindingApi, commenting?: DiffCommentApi) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ shell }}>
      <FileCard file={FILE} findings={findings} commenting={commenting} />
    </NextIntlClientProvider>,
  );
}

/** The row element of a code line, found through its text. */
const rowOf = (text: string) => screen.getByText(text).parentElement as HTMLElement;

describe("FileCard findings", () => {
  it("renders a finding card right under its start_line and labels the line by severity", () => {
    renderCard(api([finding("f1", "CRITICAL", 2)]));
    const card = screen.getByTestId("card-f1");
    const row = rowOf("const b = 3;");
    // card follows the anchored row (and not the next line) in document order
    expect(row.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rowOf("const c = 4;").compareDocumentPosition(card) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(row.parentElement).toContainElement(card);
    expect(within(row).getByText("blocker")).toBeInTheDocument();
    expect(within(rowOf("const c = 4;")).queryByText("blocker")).not.toBeInTheDocument();
  });

  it("labels warning and suggestion findings, using the worst severity when a line has several", () => {
    renderCard(api([finding("w", "WARNING", 2), finding("s", "SUGGESTION", 2), finding("g", "SUGGESTION", 3)]));
    expect(within(rowOf("const b = 3;")).getByText("warning")).toBeInTheDocument();
    expect(within(rowOf("const b = 3;")).queryByText("suggestion")).not.toBeInTheDocument();
    expect(within(rowOf("const c = 4;")).getByText("suggestion")).toBeInTheDocument();
  });

  it("shows the file dot only when the file has finding lines", () => {
    renderCard(api([finding("f1", "WARNING", 2)]));
    expect(screen.getByTestId("file-finding-dot")).toHaveAccessibleName("Has review findings");
    cleanup();
    renderCard(api([]));
    expect(screen.queryByTestId("file-finding-dot")).not.toBeInTheDocument();
  });

  it("keeps the finding dot separate from the comment counter", () => {
    renderCard(api([finding("f1", "WARNING", 2)]), COMMENTS);
    expect(screen.getByTestId("file-finding-dot")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument(); // comment count, not a finding count
    cleanup();
    renderCard(api([]), COMMENTS);
    expect(screen.queryByTestId("file-finding-dot")).not.toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("lists findings whose line is not in the diff at the bottom, without a line label", () => {
    renderCard(api([finding("far", "CRITICAL", 99)]));
    expect(screen.getByTestId("card-far")).toBeInTheDocument();
    expect(screen.getByText("1 finding(s) on lines outside this diff")).toBeInTheDocument();
    expect(screen.queryByText("blocker")).not.toBeInTheDocument();
    const last = rowOf("const c = 4;");
    expect(last.compareDocumentPosition(screen.getByTestId("card-far")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders the plain diff when no findings API is passed", () => {
    renderCard();
    expect(screen.getByText("const c = 4;")).toBeInTheDocument();
    expect(screen.queryByTestId("file-finding-dot")).not.toBeInTheDocument();
    expect(screen.queryByText("blocker")).not.toBeInTheDocument();
    expect(screen.queryByText(/outside this diff/)).not.toBeInTheDocument();
  });
});
