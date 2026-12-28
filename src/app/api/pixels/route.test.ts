import { beforeEach, expect, test, vi } from 'vitest';
import { isEntityIdInUse } from '@/lib/entity';
import { getQueryFilters, parseRequest } from '@/lib/request';
import { canCreateTeamWebsite, canCreateWebsite, canViewAllResources } from '@/permissions';
import { createPixel, getPixels, getUserPixels } from '@/queries/prisma';
import { GET, POST } from './route';

vi.mock('@/lib/request', () => ({
  getQueryFilters: vi.fn(),
  parseRequest: vi.fn(),
}));

vi.mock('@/lib/entity', () => ({
  isEntityIdInUse: vi.fn(),
}));

vi.mock('@/permissions', () => ({
  canCreateTeamWebsite: vi.fn(),
  canCreateWebsite: vi.fn(),
  canViewAllResources: vi.fn(),
}));

vi.mock('@/queries/prisma', () => ({
  createPixel: vi.fn(),
  getPixels: vi.fn(),
  getUserPixels: vi.fn(),
}));

const parseRequestMock = vi.mocked(parseRequest);
const getQueryFiltersMock = vi.mocked(getQueryFilters);
const canCreateTeamWebsiteMock = vi.mocked(canCreateTeamWebsite);
const canCreateWebsiteMock = vi.mocked(canCreateWebsite);
const canViewAllResourcesMock = vi.mocked(canViewAllResources);
const createPixelMock = vi.mocked(createPixel);
const getPixelsMock = vi.mocked(getPixels);
const getUserPixelsMock = vi.mocked(getUserPixels);
const isEntityIdInUseMock = vi.mocked(isEntityIdInUse);

beforeEach(() => {
  parseRequestMock.mockReset();
  getQueryFiltersMock.mockReset();
  canCreateTeamWebsiteMock.mockReset();
  canCreateWebsiteMock.mockReset();
  canViewAllResourcesMock.mockReset();
  createPixelMock.mockReset();
  getPixelsMock.mockReset();
  getUserPixelsMock.mockReset();
  isEntityIdInUseMock.mockReset();
});

test('POST requires pixel slugs to be at least 8 characters so create matches edit validation', async () => {
  parseRequestMock.mockResolvedValue({
    auth: {
      user: {
        id: 'user-1',
      },
    },
    body: {
      name: 'Pixel',
      slug: 'abcdefgh',
    },
    error: undefined,
  });
  canCreateWebsiteMock.mockResolvedValue(true);
  createPixelMock.mockResolvedValue({ id: 'pixel-1' } as any);

  const response = await POST(new Request('http://localhost/api/pixels', { method: 'POST' }));
  const schema = parseRequestMock.mock.calls[0][1] as {
    safeParse: (value: unknown) => { success: boolean };
  };

  expect(schema.safeParse({ name: 'Pixel', slug: '1234567' }).success).toBe(false);
  expect(schema.safeParse({ name: 'Pixel', slug: '12345678' }).success).toBe(true);
  expect(createPixelMock).toHaveBeenCalledWith({
    id: expect.any(String),
    name: 'Pixel',
    slug: 'abcdefgh',
    teamId: undefined,
    userId: 'user-1',
  });
  expect(response.status).toBe(200);
});

test('GET returns the full catalog for admins', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'admin-1', role: 'admin', isAdmin: true } },
    query: {},
    error: undefined,
  });
  getQueryFiltersMock.mockResolvedValue({});
  canViewAllResourcesMock.mockReturnValue(true);
  getPixelsMock.mockResolvedValue({ data: [{ id: 'pixel-1' }] } as any);

  const response = await GET(new Request('http://localhost/api/pixels'));

  expect(response.status).toBe(200);
  expect(getPixelsMock).toHaveBeenCalledWith({}, {});
  expect(getUserPixelsMock).not.toHaveBeenCalled();
});

test('GET returns the full catalog for view-only', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'viewer-1', role: 'view-only', isAdmin: false } },
    query: {},
    error: undefined,
  });
  getQueryFiltersMock.mockResolvedValue({});
  canViewAllResourcesMock.mockReturnValue(true);
  getPixelsMock.mockResolvedValue({ data: [{ id: 'pixel-1' }] } as any);

  const response = await GET(new Request('http://localhost/api/pixels'));

  expect(response.status).toBe(200);
  expect(getPixelsMock).toHaveBeenCalledWith({}, {});
  expect(getUserPixelsMock).not.toHaveBeenCalled();
});

test('GET returns owned pixels for a user role', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'user-1', role: 'user', isAdmin: false } },
    query: {},
    error: undefined,
  });
  getQueryFiltersMock.mockResolvedValue({});
  canViewAllResourcesMock.mockReturnValue(false);
  getUserPixelsMock.mockResolvedValue({ data: [{ id: 'pixel-owned' }] } as any);

  const response = await GET(new Request('http://localhost/api/pixels'));

  expect(response.status).toBe(200);
  expect(getUserPixelsMock).toHaveBeenCalledWith('user-1', {});
  expect(getPixelsMock).not.toHaveBeenCalled();
});

const entityId = '9b27b8ed-d01f-4a51-acaf-7b68f333431e';

// Authorization resolves an id across websites, links, pixels and boards, so a
// pixel created with another tenant's website/link/board id would shadow it.
test('POST rejects a caller-supplied id already used by another entity', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'attacker' } },
    body: { id: entityId, name: 'Pixel', slug: 'abcdefgh' },
    error: undefined,
  });
  canCreateWebsiteMock.mockResolvedValue(true);
  isEntityIdInUseMock.mockResolvedValue(true);

  const response = await POST(new Request('http://localhost/api/pixels', { method: 'POST' }));

  expect(isEntityIdInUseMock).toHaveBeenCalledWith(entityId);
  expect(createPixelMock).not.toHaveBeenCalled();
  expect(response.status).toBe(400);
});

test('POST keeps a caller-supplied id when no entity uses it', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'user-1' } },
    body: { id: entityId, name: 'Pixel', slug: 'abcdefgh' },
    error: undefined,
  });
  canCreateWebsiteMock.mockResolvedValue(true);
  isEntityIdInUseMock.mockResolvedValue(false);
  createPixelMock.mockResolvedValue({ id: entityId } as any);

  const response = await POST(new Request('http://localhost/api/pixels', { method: 'POST' }));

  expect(createPixelMock).toHaveBeenCalledWith(expect.objectContaining({ id: entityId }));
  expect(response.status).toBe(200);
});

// Team pixels depend only on team permission; a past-due personal account must not block them.
test('POST creates a team pixel from the team check alone', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'user-1' } },
    body: { name: 'Pixel', slug: 'abcdefgh', teamId: 'team-1' },
    error: undefined,
  });
  canCreateTeamWebsiteMock.mockResolvedValue(true);
  canCreateWebsiteMock.mockResolvedValue(false);
  createPixelMock.mockResolvedValue({ id: 'pixel-1' } as any);

  const response = await POST(new Request('http://localhost/api/pixels', { method: 'POST' }));

  expect(canCreateTeamWebsiteMock).toHaveBeenCalledWith(expect.anything(), 'team-1');
  expect(createPixelMock).toHaveBeenCalledWith(expect.objectContaining({ teamId: 'team-1' }));
  expect(response.status).toBe(200);
});

test('POST rejects a team pixel when the team check fails', async () => {
  parseRequestMock.mockResolvedValue({
    auth: { user: { id: 'user-1' } },
    body: { name: 'Pixel', slug: 'abcdefgh', teamId: 'team-1' },
    error: undefined,
  });
  canCreateTeamWebsiteMock.mockResolvedValue(false);
  canCreateWebsiteMock.mockResolvedValue(true);

  const response = await POST(new Request('http://localhost/api/pixels', { method: 'POST' }));

  expect(createPixelMock).not.toHaveBeenCalled();
  expect(response.status).toBe(401);
});
