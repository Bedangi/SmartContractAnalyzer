import { apiRequest } from "./api";

export function getSiteRecommendations(sourceUrl, options = {}) {
  const query = new URLSearchParams({ source_url: sourceUrl });
  return apiRequest(
    `/api/analysis/recommendations?${query.toString()}`,
    options
  );
}
