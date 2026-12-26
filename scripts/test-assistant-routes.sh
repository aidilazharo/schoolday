#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/AssistantRouteHarness.java" <<'JAVA'
import com.schoolday.app.AssistantRoutePolicy;
public class AssistantRouteHarness {
    static int tests;
    static void check(boolean result) {
        tests++;
        if (!result) throw new AssertionError("Assistant route check " + tests);
    }
    public static void main(String[] args) {
        String action=AssistantRoutePolicy.ACTION;
        var q=AssistantRoutePolicy.parse(action,"schoolday_quiz",false,"fixture-A",1000);
        check(q!=null);
        check(q.destination.equals("Quiz") && q.category.equals("Learn"));
        var s=AssistantRoutePolicy.parse(action,"schoolday_support",false,"fixture-A",1000);
        check(s!=null && s.destination.equals("Support") && s.category.equals("Me"));
        check(q.validFor("fixture-A",1000));
        check(q.validFor("fixture-A",30999));
        check(!q.validFor("fixture-A",31000));
        check(!q.validFor("fixture-A",999));
        check(!q.validFor("fixture-B",2000));
        check(!q.validFor(null,2000));
        for(String feature:new String[]{null,"","quiz","schoolday_quiz ","Chats","upload","https://schoolday.my","schoolday_support/anything"})
            check(AssistantRoutePolicy.parse(action,feature,false,"fixture-A",1000)==null);
        check(AssistantRoutePolicy.parse(null,"schoolday_quiz",false,"fixture-A",1000)==null);
        check(AssistantRoutePolicy.parse("android.intent.action.VIEW","schoolday_quiz",false,"fixture-A",1000)==null);
        check(AssistantRoutePolicy.parse(action,"schoolday_quiz",true,"fixture-A",1000)==null);
        check(AssistantRoutePolicy.parse(action,"schoolday_quiz",false,null,1000)==null);
        check(AssistantRoutePolicy.parse(action,"schoolday_quiz",false,"",1000)==null);
        check(AssistantRoutePolicy.parse(action,"schoolday_quiz",false,"fixture-A",-1)==null);
        System.out.println("Assistant navigation checks passed: "+tests);
    }
}
JAVA
if command -v javac >/dev/null; then
  compiler=(javac)
else
  compiler=(java --module jdk.compiler/com.sun.tools.javac.Main)
fi
"${compiler[@]}" -d "$tmp" "$root/apps/android/app/src/main/java/com/schoolday/app/AssistantRoutePolicy.java" "$tmp/AssistantRouteHarness.java"
java -cp "$tmp" AssistantRouteHarness
