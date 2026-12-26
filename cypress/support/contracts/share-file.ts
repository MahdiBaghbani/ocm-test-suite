/// <reference types="cypress" />

import type { AcceptedInvitation } from "../shared/mitm-traffic";
import type { ActorCredentials } from "./login";

// With capture, the accepted pair proves who the contact is. Without it, a
// single new card only proves that a card appeared.
export type RecipientEvidence =
  | { accepted: AcceptedInvitation }
  | { knownCardUids: string[] };

// Post-contact file sharing operation. Used by contact-token and contact-wayf
// flows after the federated contact has been established. Distinct from the
// share-with FLOW: any adapter that exposes a federated-share-with-known-
// contact code path can implement this, including vendors that do NOT support
// the unknown-party share-with flow.
export type ShareFileSenderAdapter = {
  key: string;
  prepareShareFile(params: {
    sharedFileName: string;
    sourceFileName?: string;
  }): Cypress.Chainable<{ expectedContent?: string }>;
  sendFileToFederatedRecipient(params: {
    sharedFileName: string;
    federatedRecipientId: string;
  }): void;
  // Set by senders that can check the saved contact before sharing with it.
  savedContacts?: {
    readCardUids(params: {
      credentials: ActorCredentials;
    }): Cypress.Chainable<string[]>;
    sendFile(params: {
      sharedFileName: string;
      credentials: ActorCredentials;
      evidence: RecipientEvidence;
    }): void;
  };
};

export type ShareFileReceiverAdapter = {
  key: string;
  acceptIncomingShare(params: { sharedFileName: string }): void;
  assertSharedFileContent?(params: {
    sharedFileName: string;
    expectedContent: string;
  }): void;
};
