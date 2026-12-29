/// <reference types="cypress" />

import { resolveActorCredentials } from "../../support/actors/credentials";
import type { ScenarioCase } from "../../support/contracts/contact-token";
import {
  ensureRuntimeDir,
  installHooks,
  readRuntime,
  requireString,
  runtimePath,
  setBaseUrl,
} from "../../support/shared/procedural-flow";
import { sendFileToAcceptedRecipient } from "../../support/shared/accepted-recipient";
import { takeEvidenceScreenshot } from "../../support/shared/evidence";
import { defineIdpLoginPrewarm } from "../../support/shared/idp-prewarm";
import { defineContactTrustSetupSteps } from "../../support/shared/contact-trust-setup";

export function defineContactTokenScenarioCase(scenarioCase: ScenarioCase) {
  describe(scenarioCase.id, () => {
    const flowId = "contact-token";
    const scenarioRuntimePath = runtimePath(flowId, scenarioCase.id);

    installHooks();

    before(() => {
      return ensureRuntimeDir();
    });

    defineIdpLoginPrewarm([
      {
        role: "sender",
        login: scenarioCase.senderLogin,
        actor: scenarioCase.sender,
        scenarioId: scenarioCase.id,
      },
      {
        role: "receiver",
        login: scenarioCase.receiverLogin,
        actor: scenarioCase.receiver,
        scenarioId: scenarioCase.id,
      },
    ]);

    defineContactTrustSetupSteps({
      scenarioCase,
      scenarioRuntimePath,
      resourceRuntimeKey: "sharedFileName",
      resourceName: `contact-token-${scenarioCase.id}.txt`,
    });

    it("sender shares file -> receiver can accept", () => {
      return sendFileToAcceptedRecipient(scenarioCase, scenarioRuntimePath);
    });

    it("receiver accepts share -> file visible", () => {
      return resolveActorCredentials(scenarioCase.receiver).then((receiverCredentials) => {
        setBaseUrl(scenarioCase.receiverIdentity.getBaseUrl());

        scenarioCase.receiverLogin.login(receiverCredentials);
        scenarioCase.receiverLogin.assertLoggedIn();

        return readRuntime(scenarioRuntimePath).then((runtime) => {
          const sharedFileName = requireString(
            scenarioRuntimePath,
            runtime,
            "sharedFileName",
          );

          scenarioCase.receiverShareFile.acceptIncomingShare({ sharedFileName });
          takeEvidenceScreenshot({
            scenarioId: scenarioCase.id,
            sequence: 7,
            actor: "receiver",
            checkpoint: "share-visible",
          });

          const expectedContent =
            typeof runtime["expectedContent"] === "string"
              ? runtime["expectedContent"]
              : undefined;

          if (
            scenarioCase.receiverShareFile.assertSharedFileContent !== undefined &&
            expectedContent !== undefined
          ) {
            scenarioCase.receiverShareFile.assertSharedFileContent({
              sharedFileName,
              expectedContent,
            });
          }
        });
      });
    });
  });
}
