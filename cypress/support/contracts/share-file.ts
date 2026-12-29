/// <reference types="cypress" />

export type AcceptedInvitation = {
  userID: string;
  recipientProvider: string;
};

// Post-contact file sharing operation. Used by contact-token and contact-wayf
// flows after the federated contact has been established. Distinct from the
// share-with FLOW: any adapter that exposes a federated-share-with-known-
// contact code path can implement this, including vendors that do NOT support
// the unknown-party share-with flow.
type ShareFileSenderBase = {
  key: string;
  prepareShareFile(params: {
    sharedFileName: string;
    sourceFileName?: string;
  }): Cypress.Chainable<{ expectedContent?: string }>;
};

export type ShareFileSenderAdapter = ShareFileSenderBase & (
  | {
      sendFileToFederatedRecipient(params: {
        sharedFileName: string;
        federatedRecipientId: string;
      }): void;
    }
  | {
      sendFileToSavedContact(params: {
        sharedFileName: string;
        username: string;
        accepted: AcceptedInvitation;
      }): void;
    }
);

export type ShareFileReceiverAdapter = {
  key: string;
  acceptIncomingShare(params: { sharedFileName: string }): void;
  assertSharedFileContent?(params: {
    sharedFileName: string;
    expectedContent: string;
  }): void;
};
