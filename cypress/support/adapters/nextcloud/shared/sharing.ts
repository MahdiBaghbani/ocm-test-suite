/// <reference types="cypress" />

import { escapeRegExp } from "../../../shared/text";
import { parseRemoteHostFromFederatedRecipientId } from "../../../shared/urls";
import {
  ensureFileExists,
  ensureFilesAppLoadedForShareAcceptance,
  fileRowShowsSharedBadge,
  getFileRow,
} from "./files";
import {
  assertPostedRecipient,
  readRemoteSharees,
  type RemoteSharee,
  requireRemoteSharee,
  type SavedRecipient,
  showsRemoteSharee,
} from "./saved-contacts";

export function openSharingPanel(sharedFileName: string): void {
  getFileRow(sharedFileName).within(() => {
    cy.get(
      '[data-cy-files-list-row-action="sharing-status"] button, button[aria-label="Sharing options"]',
      { timeout: 20000 },
    )
      .first()
      .should("be.visible")
      .click();
  });

  // External shares combobox exists within the sharing panel.
  cy.get('.sharing-search__input input[role="combobox"]', { timeout: 20000 }).should(
    "be.visible",
  );
}

function getExternalShareCombobox(): Cypress.Chainable<JQuery<HTMLInputElement>> {
  return cy
    .contains("h4, h3, h2, legend, label", /^External shares$/, { timeout: 20000 })
    .scrollIntoView()
    .should("be.visible")
    .then(($heading) => {
      const $section = $heading.closest("section");
      if ($section.length > 0) {
        return $section;
      }

      const $closestAncestorWithCombobox = $heading
        .parents()
        .filter((_, el) => {
          return Cypress.$(el).find('.sharing-search__input input[role="combobox"]').length > 0;
        })
        .first();

      if ($closestAncestorWithCombobox.length > 0) {
        return $closestAncestorWithCombobox;
      }

      return $heading.parent();
    })
    .within(() => {
      cy.get('.sharing-search__input input[role="combobox"]', { timeout: 20000 })
        .scrollIntoView()
        .should("be.visible")
        .as("externalShareCombobox");
    })
    .then(() => {
      return cy.get("@externalShareCombobox") as Cypress.Chainable<JQuery<HTMLInputElement>>;
    });
}

function waitForExternalShareCreateConfirmation(sharedFileName: string): void {
  const pollTimeoutMs = 20000;
  const pollIntervalMs = 350;
  // Start the deadline on the first poll cycle; Cypress queues work before it runs.
  let startedAt: number | null = null;

  const pollForConfirmation = (): Cypress.Chainable<unknown> => {
    return cy.get("body").then(($body) => {
      startedAt ??= Date.now();

      const toastVisible = $body
        .find('[role="alert"], .toast, .toastify')
        .filter(":visible")
        .toArray()
        .some((el) => /Share saved/i.test(Cypress.$(el).text()));

      if (toastVisible) {
        return cy.wrap(null, { log: false });
      }

      if (fileRowShowsSharedBadge(sharedFileName, $body)) {
        return cy.wrap(null, { log: false });
      }

      const elapsed = Date.now() - startedAt;
      if (elapsed >= pollTimeoutMs) {
        throw new Error(
          [
            "External share create did not show confirmation.",
            'Expected "Share saved" toast or a "Shared" badge on the file row.',
            `file: ${sharedFileName}`,
          ].join(" "),
        );
      }

      return cy.wait(pollIntervalMs, { log: false }).then(() => {
        return pollForConfirmation();
      });
    });
  };

  pollForConfirmation();
}

export function addExternalShare(
  federatedRecipientId: string,
  sharedFileName: string,
): void {
  const remoteHost = parseRemoteHostFromFederatedRecipientId(federatedRecipientId);

  getExternalShareCombobox().clear().type(federatedRecipientId);

  cy.contains(
    '[role="option"], ul[role="listbox"] li, [role="listbox"] [role="option"]',
    new RegExp(`on\\s+${escapeRegExp(remoteHost)}`),
    { timeout: 20000 },
  )
    .should("be.visible")
    .click();

  cy.contains("h1", new RegExp(`on remote server\\s+${escapeRegExp(remoteHost)}`), {
    timeout: 20000,
  }).should("be.visible");

  saveExternalShare(sharedFileName);
}

export function addSavedContactShare(params: {
  recipient: SavedRecipient;
  cardCount: number;
  sharedFileName: string;
}): void {
  const { recipient, sharedFileName } = params;
  const senderOrigin = new URL(String(Cypress.config("baseUrl"))).origin;

  cy.intercept(
    { method: "GET", pathname: "**/apps/files_sharing/api/v1/sharees" },
    (req) => {
      // The picker may also search for a partly typed address.
      if (req.query.search === recipient.cloudId && new URL(req.url).origin === senderOrigin) {
        req.alias = "savedContactSearch";
      }
    },
  );

  getExternalShareCombobox().clear().type(recipient.cloudId, {
    delay: 0,
    log: false,
    parseSpecialCharSequences: false,
  });

  cy.wait("@savedContactSearch", { timeout: 20000 }).then(({ request, response }) => {
    expect(response?.statusCode, "recipient search status").to.eq(200);
    const pages = [readRemoteSharees(response.body)];
    // Nextcloud offsets cards before filtering. Even an empty page can precede a duplicate.
    const url = new URL(request.url);
    url.searchParams.set("format", "json");
    for (let page = 2; page <= Math.max(2, params.cardCount); page++) {
      url.searchParams.set("page", String(page));
      cy.request({
        url: url.href,
        headers: { "OCS-APIRequest": "true", Accept: "application/json" },
        followRedirect: false,
        failOnStatusCode: false,
        log: false,
      }).then(({ status, body }) => {
        expect(status, "recipient search status").to.eq(200);
        pages.push(readRemoteSharees(body));
      });
    }

    cy.then(() => {
      const sharee = requireRemoteSharee(pages, recipient);

      cy.get<HTMLElement>('[role="option"]', { timeout: 20000 })
        .filter((_, el) => {
          const labels = Array.from(el.querySelectorAll("*"), ({ textContent }) => textContent ?? "");
          return showsRemoteSharee(labels, sharee);
        })
        .should("have.length", 1)
        .and("be.visible")
        .click();

      saveExternalShare(sharedFileName, sharee);
    });
  });
}

function saveExternalShare(sharedFileName: string, sharee?: RemoteSharee): void {
  cy.intercept("POST", "**/ocs/v2.php/apps/files_sharing/api/v1/shares**").as(
    "ocsShareCreate",
  );

  cy.contains("button", "Save share", { timeout: 20000 })
    .should("be.visible")
    .click();

  cy.wait("@ocsShareCreate", { timeout: 20000 }).then((interception) => {
    if (sharee) assertPostedRecipient(sharee, interception.request.body);
    const statusCode = interception.response?.statusCode;
    expect(statusCode, "OCS share create status code").to.be.oneOf([200, 201]);
  });

  waitForExternalShareCreateConfirmation(sharedFileName);
}

export function handleShareAcceptance(
  sharedFileName: string,
  options: { remainingAttempts: number },
): void {
  const pollTimeoutMs = 15000;
  const pollIntervalMs = 350;
  // Start the deadline on the first poll cycle; Cypress queues work before it runs.
  let startedAt: number | null = null;

  const hasRemoteShareDialogButton = ($body: JQuery<HTMLElement>) => {
    return $body.find('button:contains("Add remote share")').filter(":visible").length > 0;
  };

  const pollForRemoteShareDialogButton = (): Cypress.Chainable<boolean> => {
    return cy.get("body").then(($body) => {
      startedAt ??= Date.now();

      if (hasRemoteShareDialogButton($body)) {
        return cy.wrap(true, { log: false });
      }

      const elapsed = Date.now() - startedAt;
      if (elapsed >= pollTimeoutMs) {
        return cy.wrap(false, { log: false });
      }

      return cy.wait(pollIntervalMs, { log: false }).then(() => {
        return pollForRemoteShareDialogButton();
      });
    });
  };

  pollForRemoteShareDialogButton().then((dialogVisible) => {
    if (!dialogVisible) {
      ensureFileExists(sharedFileName);
      return;
    }

    if (options.remainingAttempts <= 0) {
      throw new Error("Remote share dialog kept appearing after retries");
    }

    cy.contains("button", "Add remote share", { timeout: 20000 })
      .should("be.visible")
      .click();

    cy.reload();
    ensureFilesAppLoadedForShareAcceptance();
    handleShareAcceptance(sharedFileName, {
      remainingAttempts: options.remainingAttempts - 1,
    });
  });
}
