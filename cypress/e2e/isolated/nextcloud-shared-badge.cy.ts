/// <reference types="cypress" />

import { fileRowShowsSharedBadge } from "../../support/adapters/nextcloud/shared/files";

const fileName = "report.txt";

function row(name: string, action: string): string {
  // No whitespace between cells: the row text joins the name and the action.
  return `<tr data-cy-files-list-row-name="${name}"><td>${name}</td><td>${action}</td></tr>`;
}

function statusButton(content: string): string {
  return `<button data-cy-files-list-row-action="sharing-status">${content}</button>`;
}

const cases = [
  {
    title: "accepts the label when the action is the button",
    rows: row(fileName, statusButton("<span>Shared</span>")),
    expected: true,
  },
  {
    title: "accepts the label when the action wraps the button",
    rows: row(
      fileName,
      '<div data-cy-files-list-row-action="sharing-status"><button><span> Shared </span></button></div>',
    ),
    expected: true,
  },
  {
    title: "ignores Shared in the file name",
    fileName: "Shared report.txt",
    rows: row("Shared report.txt", statusButton("<span>Share</span>")),
    expected: false,
  },
  {
    title: "ignores a longer label containing Shared",
    rows: row(fileName, statusButton("<span>Not</span> <span>Shared</span>")),
    expected: false,
  },
  {
    title: "ignores SVG text",
    rows: row(fileName, statusButton("<svg><title>Shared</title><text y='20'>Shared</text></svg>")),
    expected: false,
  },
  {
    title: "ignores a hidden label",
    rows: row(fileName, statusButton('Share<span style="display: none">Shared</span>')),
    expected: false,
  },
  {
    title: "ignores a visually hidden label",
    rows: row(fileName, statusButton('<span class="hidden-visually">Shared</span>')),
    expected: false,
  },
  {
    title: "ignores other row actions",
    rows: row(fileName, '<button data-cy-files-list-row-action="other">Shared</button>'),
    expected: false,
  },
  {
    title: "ignores the badge of another row",
    rows:
      row("other.txt", statusButton("<span>Shared</span>")) +
      row(fileName, statusButton("<span>Share</span>")),
    expected: false,
  },
];

describe("fileRowShowsSharedBadge", () => {
  cases.forEach((testCase) => {
    it(testCase.title, () => {
      cy.document().then((doc) => {
        doc.body.innerHTML = `<table class="files-list__table"><tbody class="files-list__tbody">${testCase.rows}</tbody></table>`;
      });

      cy.get("body").then(($body) => {
        expect(fileRowShowsSharedBadge(testCase.fileName ?? fileName, $body)).to.equal(
          testCase.expected,
        );
      });
    });
  });
});
