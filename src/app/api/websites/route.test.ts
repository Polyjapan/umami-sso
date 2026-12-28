import { beforeEach, expect, test, vi } from 'vitest';
import { isEntityIdInUse } from '@/lib/entity';
import { getQueryFilters, parseRequest } from '@/lib/request';
import { canCreateWebsite, canViewAllResources } from '@/permissions';
import { createWebsite } from '@/queries/prisma';
import {
  getAllUserWebsitesIncludingTeamAccess,
  getUserWebsites,
  getWebsites,
} from '@/queries/prisma/website';
import { GET, POST } from './route';

vi.mock('@/lib/entity', () => ({
  isEntityIdInUse: vi.fn(),
}));

vi.mock('@/lib/request', () => ({
  getQueryFilters: vi.fn(),
  parseRequest: vi.fn(),
}));

vi.mock('@/permissions', () => ({
  canCreateTeamWebsite: vi.fn(),
  canCreateWebsite: vi.fn(),
  canViewAllResources: vi.fn(),
}));

vi.mock('@/queries/prisma', () => ({
  createShare: vi.fn(),
  createWebsite: vi.fn(),
  getTeamWebsiteCount: vi.fn(),
  getWebsiteCount: vi.fn(),
}));

vi.mock('@/queries/prisma/website', () => ({
  getAllUserWebsitesIncludingTeamAccess: vi.fn(),
  getUserWebsites: vi.fn(),
  getWebsites: vi.fn(),
}));

vi.mock('@/lib/load', () => ({
  fetchAccount: vi.fn(),
  fetchTeam: vi.fn(),
}));

vi.mock('@/lib/subscription', () => ({
  getCloudWebsiteLimit: vi.fn(),
}));

const parseRequestMock = vi.mocked(parseRequest);
const getQueryFiltersMock = vi.mocked(getQueryFilters);
const canViewAllResourcesMock = vi.mocked(canViewAllResources);
const getWebsitesMock = vi.mocked(getWebsites);
const getUserWebsitesMock = vi.mocked(getUserWebsites);
const getAllUserWebsitesIncludingTeamAccessMock = vi.mocked(getAllUserWebsitesIncludingTeamAccess);
const canCreateWebsiteMock = vi.mocked(canCreateWebsite);
const createWebsiteMock = vi.mocked(createWebsite);
const isEntityIdInUseMock = vi.mocked(isEntityIdInUse);

const entityId = '9b27b8ed-d01f-4a51-acaf-7b68f333431e';

beforeEach(() => {
  canCreateWebsiteMock.mockReset();
  createWebsiteMock.mockReset();
  isEntityIdInUseMock.mockReset();
  parseRequestMock.mockReset();
  getQueryFiltersMock.mockReset();
  canViewAllResourcesMock.mockReset();
  getWebsitesMock.mockReset();
  getUserWebsitesMock.mockReset();
  getAllUserWebsitesIncludingTeamAccessMock.mockReset();
});

test('GET returns the full catalog for admins', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'admin-1', role: 'admin', isAdmin: true } },
    query: {},
    error: undefined,
  });
  getQueryFiltersMock.mockResolvedValue({});
  canViewAllResourcesMock.mockReturnValue(true);
  getWebsitesMock.mockResolvedValue({ data: [{ id: 'website-1' }] } as any);

  const response = await GET(new Request('http://localhost/api/websites'));

  expect(response.status).toBe(200);
  expect(getWebsitesMock).toHaveBeenCalled();
  expect(getUserWebsitesMock).not.toHaveBeenCalled();
});

test('GET returns the full catalog for view-only and ignores includeTeams', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'viewer-1', role: 'view-only', isAdmin: false } },
    query: { includeTeams: '1' },
    error: undefined,
  });
  getQueryFiltersMock.mockResolvedValue({});
  canViewAllResourcesMock.mockReturnValue(true);
  getWebsitesMock.mockResolvedValue({ data: [{ id: 'website-1' }] } as any);

  const response = await GET(new Request('http://localhost/api/websites?includeTeams=1'));

  expect(response.status).toBe(200);
  expect(getWebsitesMock).toHaveBeenCalled();
  expect(getAllUserWebsitesIncludingTeamAccessMock).not.toHaveBeenCalled();
});

test('GET returns owned websites for a user role', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'user-1', role: 'user', isAdmin: false } },
    query: {},
    error: undefined,
  });
  getQueryFiltersMock.mockResolvedValue({});
  canViewAllResourcesMock.mockReturnValue(false);
  getUserWebsitesMock.mockResolvedValue({ data: [{ id: 'website-owned' }] } as any);

  const response = await GET(new Request('http://localhost/api/websites'));

  expect(response.status).toBe(200);
  expect(getUserWebsitesMock).toHaveBeenCalledWith('user-1', {});
  expect(getWebsitesMock).not.toHaveBeenCalled();
});

// Authorization resolves an id across websites, links, pixels and boards, so a
// website created with another tenant's pixel/link/board id would shadow it.
test('POST rejects a caller-supplied id already used by another entity', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'attacker' } },
    body: { id: entityId, name: 'shadow', domain: 'attacker.example' },
    error: undefined,
  } as any);
  canCreateWebsiteMock.mockResolvedValue(true);
  isEntityIdInUseMock.mockResolvedValue(true);

  const response = await POST(new Request('http://localhost/api/websites', { method: 'POST' }));

  expect(isEntityIdInUseMock).toHaveBeenCalledWith(entityId);
  expect(createWebsiteMock).not.toHaveBeenCalled();
  expect(response.status).toBe(400);
});

// Caller-supplied ids are supported so a website can keep its id across instances.
test('POST keeps a caller-supplied id when no entity uses it', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'user-1' } },
    body: { id: entityId, name: 'Site', domain: 'example.com' },
    error: undefined,
  } as any);
  canCreateWebsiteMock.mockResolvedValue(true);
  isEntityIdInUseMock.mockResolvedValue(false);
  createWebsiteMock.mockResolvedValue({ id: entityId, name: 'Site' } as any);

  const response = await POST(new Request('http://localhost/api/websites', { method: 'POST' }));

  expect(createWebsiteMock).toHaveBeenCalledWith(expect.objectContaining({ id: entityId }));
  expect(response.status).toBe(200);
});

test('POST generates an id without an entity lookup when none is supplied', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'user-1' } },
    body: { name: 'Site', domain: 'example.com' },
    error: undefined,
  } as any);
  canCreateWebsiteMock.mockResolvedValue(true);
  createWebsiteMock.mockResolvedValue({ id: 'generated', name: 'Site' } as any);

  const response = await POST(new Request('http://localhost/api/websites', { method: 'POST' }));

  expect(isEntityIdInUseMock).not.toHaveBeenCalled();
  expect(createWebsiteMock).toHaveBeenCalledWith(
    expect.objectContaining({ id: expect.any(String) }),
  );
  expect(response.status).toBe(200);
});
