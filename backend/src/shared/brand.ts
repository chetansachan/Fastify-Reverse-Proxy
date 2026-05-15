export type Brand<T, B extends string> = T & { readonly __brand: B };

export type RouteId = Brand<string, 'RouteId'>;
export type UpstreamName = Brand<string, 'UpstreamName'>;

export const asRouteId = (value: string): RouteId => value as RouteId;
export const asUpstreamName = (value: string): UpstreamName => value as UpstreamName;
