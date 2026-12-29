import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { buildApi } from "./app.js";
import {
  noCareerCertifications,
  type PreviewableCertifications,
} from "./career-certification-routes.js";
import { tenantFeatures } from "./hosted-application.js";

const ownerToken = "owner-token-for-tests-0123456789abcdef";
const preview = { kind: "preview", organisations: ["org-a"] } as const;
const repositoryReader = { listRepositories: async () => [] };

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("features in preview", () => {
  it("reach a listed organisation and leave every other one without them", () => {
    const features = {
      certifications: preview,
      repositoryFacts: preview,
      repositoryReader,
      repositoryWatch: true,
    };
    expect(tenantFeatures(features, "org-a")).toEqual({
      certifications: "preview",
      repositoryReader,
      repositoryWatch: true,
      repositoryPreview: true,
    });
    expect(tenantFeatures(features, "org-b")).toEqual({});
    expect(tenantFeatures({}, "org-a")).toEqual({});
  });

  it("carry no preview mark once they are on for everyone", () => {
    const everyone = { kind: "everyone" } as const;
    expect(
      tenantFeatures(
        { certifications: everyone, repositoryFacts: everyone, repositoryReader },
        "org-b",
      ),
    ).toEqual({
      certifications: "on",
      repositoryReader,
      repositoryWatch: false,
      repositoryPreview: false,
    });
  });

  it("say in their answer that others do not see them", async () => {
    const read = async (careerCertifications: PreviewableCertifications) => {
      app = await buildApi({
        ownerToken,
        application: {
          service: {} as never,
          workspaceRoot: (id: string) => `/tenant/${id}`,
          careerCertifications,
        } as never,
      });
      const response = await app.inject({
        method: "GET",
        url: "/v1/workspaces/w1/career-certifications",
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      await app.close();
      return response.json();
    };
    const service = { ...noCareerCertifications, list: async () => [] };
    expect(await read({ ...service, preview: true })).toEqual({
      certifications: [],
      preview: true,
    });
    expect(await read(service)).toEqual({ certifications: [] });
  });
});
