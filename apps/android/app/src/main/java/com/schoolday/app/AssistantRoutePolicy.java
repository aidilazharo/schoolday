package com.schoolday.app;

/** Untrusted assistant signals may only navigate within the already authenticated app. */
public final class AssistantRoutePolicy {
    public static final String ACTION = "com.schoolday.app.OPEN_FEATURE";
    public static final String FEATURE = "schoolday_feature";
    static final long TTL_MS = 30_000;

    public static final class Request {
        public final String destination, category, accountScope;
        public final long createdAt;
        private Request(String destination, String category, String accountScope, long createdAt) {
            this.destination = destination;
            this.category = category;
            this.accountScope = accountScope;
            this.createdAt = createdAt;
        }
        public boolean validFor(String scope, long now) {
            return scope != null && scope.equals(accountScope) && now >= createdAt &&
                now - createdAt < TTL_MS;
        }
    }

    private AssistantRoutePolicy() {}
    public static Request parse(String action, String feature, boolean hasData, String scope, long now) {
        if (!ACTION.equals(action) || hasData || scope == null || scope.isEmpty() || now < 0) return null;
        if ("schoolday_quiz".equals(feature)) return new Request("Quiz", "Learn", scope, now);
        if ("schoolday_support".equals(feature)) return new Request("Support", "Me", scope, now);
        return null;
    }
}
