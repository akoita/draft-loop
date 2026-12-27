import type {
  ClosableStoragePort,
  OpportunityBriefStoragePort,
  WorkspaceApplicationsStoragePort,
  WorkspaceStoragePort,
} from "@draft-loop/storage";
import { storageFactory } from "./storage-factory.js";

/** The parts of a workspace's history that its applications read and write. */
export type ApplicationHistory = WorkspaceStoragePort &
  Pick<OpportunityBriefStoragePort, "getLatestOpportunityBrief"> &
  WorkspaceApplicationsStoragePort &
  ClosableStoragePort;

export async function openHistory(root: string): Promise<ApplicationHistory> {
  return storageFactory().open(root);
}
