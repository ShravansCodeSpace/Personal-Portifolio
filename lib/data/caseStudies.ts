export interface CaseStudySection {
  heading: string;
  body: string[];
}

export interface CaseStudy {
  id: string;
  title: string;
  eyebrow: string;
  summary: string;
  problem: string;
  resolution: string;
  image: string;
  imageAlt: string;
  tags: string[];
  sections: CaseStudySection[];
  takeaways: string[];
}

export const caseStudies: CaseStudy[] = [
  {
    id: "resttemplate-shared-mutation-sso-4xx",
    title: "When 4xx Was Not Just Bad Input",
    eyebrow: "SAP Commerce incident analysis",
    summary:
      "A public-safe incident note from a production 4xx spike on an SAP Commerce mobile login endpoint. The visible symptom looked like invalid SSO/token requests, but the deeper issue was runtime mutation of a shared Spring RestTemplate message-converter list.",
    problem:
      "A high-traffic user-details endpoint started showing increased 4xx responses during mobile app login. Logs pointed at SSO token refresh and user lookup, including message-converter errors, which made the issue look like bad tokens or client-side request failures at first glance.",
    resolution:
      "The fix was to stop treating HTTP client converter setup as request-time logic. The safer pattern is to configure converters once during bean creation, use a dedicated SSO RestTemplate with stable converters, or update converter lists defensively by copying, cleaning, synchronizing, and setting the list once.",
    image: "/assets/case-studies/resttemplate-shared-mutation.svg",
    imageAlt: "Diagram showing concurrent requests mutating a shared RestTemplate converter list",
    tags: ["SAP Commerce", "Spring", "RestTemplate", "SSO", "OCC", "4xx", "Concurrency", "Architecture"],
    sections: [
      {
        heading: "Incident Context",
        body: [
          "The alert came from a mobile app login/user-details endpoint where the 4xx failure rate increased sharply. The first signals pointed to SSO validation and refresh-token flows, so the investigation naturally started with tokens, request payloads, and the login path.",
          "The important learning was that the endpoint was only where the failure surfaced. The deeper problem lived inside a shared HTTP client configuration object used during SSO communication."
        ]
      },
      {
        heading: "Misleading Symptom",
        body: [
          "The logs included invalid-token style responses such as `invalid_grant`, `AUT_1803`, and failed refresh-token messages. Those are easy to interpret as a pure client or identity-provider problem.",
          "Another log line changed the direction of the investigation: `'messageConverters' must not contain null elements`. That pointed away from business data and toward the Spring HTTP client setup used by the backend while processing login requests."
        ]
      },
      {
        heading: "What Was Valid",
        body: [
          "Adding an explicit UTF-8 `StringHttpMessageConverter` was not the problem by itself. The SSO user-details call reads the response as `String.class`, then parses that response into the expected user object.",
          "For that flow, Spring needs a `StringHttpMessageConverter` so response bytes can be decoded into a Java `String` before the parser runs. Explicit UTF-8 can be a valid configuration choice."
        ]
      },
      {
        heading: "Actual Bug",
        body: [
          "The issue was how the converter was added. The code called `getMessageConverters()`, removed the existing string converter, then added a new UTF-8 converter at index zero during request execution.",
          "`getMessageConverters()` returns the actual mutable list inside the shared Spring singleton `RestTemplate`, not a copy. That means one live request can temporarily change the converter list while another request is trying to use the same client."
        ]
      },
      {
        heading: "Race Window",
        body: [
          "A simplified failure sequence looks like this: Request A gets the shared `RestTemplate`, removes `StringHttpMessageConverter`, Request B starts at the same time and sees the incomplete converter list, Request B's SSO call fails, then Request A adds the UTF-8 converter back.",
          "Even if Request A eventually restores the converter, Request B can fail during the temporary inconsistent state. Under normal traffic this can look random. Under login spikes it becomes visible as a cluster-level 4xx failure-rate increase."
        ]
      },
      {
        heading: "Bad Design",
        body: [
          "The risky design was mutating `getMessageConverters()` during request execution, repeatedly adding or removing converters on a singleton `RestTemplate`, and blindly adding form converters multiple times.",
          "That turns stable framework configuration into shared mutable runtime state. In a high-concurrency commerce system, that kind of mutation can leak across unrelated requests."
        ]
      },
      {
        heading: "Better Design",
        body: [
          "HTTP message converters should be configured once during bean creation or startup. If an SSO flow needs a special converter setup, use a dedicated `RestTemplate` for that flow instead of modifying a shared client in the hot request path.",
          "If defensive converter cleanup is unavoidable, build a new list from a copy, remove nulls, ensure the required converters exist, synchronize the update carefully, and call `setMessageConverters(updated)` once. The goal is to avoid exposing partially mutated state to other threads."
        ]
      },
      {
        heading: "Final Takeaway",
        body: [
          "The bug was not UTF-8. The bug was runtime mutation of a shared HTTP client configuration object.",
          "Encoding configuration belongs at startup, not in the hot request path. This case reinforced a simple architecture rule: shared infrastructure objects should be stable while user requests are flowing through them."
        ]
      }
    ],
    takeaways: [
      "A 4xx spike is not always caused by a bad client request.",
      "Logs that look like token failures can still be triggered by backend framework configuration issues.",
      "Spring exposes the live mutable converter list through RestTemplate#getMessageConverters().",
      "Do not add or remove message converters on a singleton HTTP client during request execution.",
      "Configure encoding and converter behavior once at startup, or use a dedicated client per integration flow.",
      "If converter cleanup is required, copy the list, clean it, synchronize carefully, and set the full list once.",
      "High-concurrency login flows reveal shared mutable state bugs faster than low-volume paths."
    ]
  },
  {
    id: "sap-commerce-indexing-beyond-basics",
    title: "Database Indexes Beyond the Basics",
    eyebrow: "SAP Commerce performance pattern",
    summary:
      "A public-safe implementation note on a recent SAP Commerce preference feature: the business rule, the indexes I added, where uniqueness is actually required, and why one main preference lookup index did not need `unique=true` for the feature to be correct.",
    problem:
      "The platform needed preference records that could be fetched quickly for a single user and preference type without creating duplicate active buckets. The challenge was designing the right lookup indexes while separating feature-level duplicate prevention from database-level uniqueness constraints.",
    resolution:
      "I mapped each index to a real query pattern, kept the composite index for the single preference fetch, and relied on the feature's controlled save/update flow to prevent duplicate main preference buckets. Entry-level uniqueness remains valid where list values must stay unique inside a bucket.",
    image: "/assets/case-studies/indexing-overview.svg",
    imageAlt: "Abstract database indexing flow with query paths and deployment guardrails",
    tags: ["SAP Commerce", "Items.xml", "Indexing", "SQL Server", "Performance", "Deployment Risk"],
    sections: [
      {
        heading: "Requirement",
        body: [
          "The requirement was to support a user preference capability in SAP Commerce where preferences can be stored and retrieved for a user across different modes such as single-value, JSON-style, and list-style preferences. For the main preference bucket, a single user should not end up with duplicate records for the same preference context.",
          "The item type already had an index, so the work was not simply about adding more database indexes. It was about proving which query patterns needed support, preserving write performance, and deciding where each uniqueness rule belonged: main bucket resolution in the feature flow, and list-entry uniqueness at the entry level."
        ]
      },
      {
        heading: "Feature Behavior",
        body: [
          "The feature was designed around a controlled save flow. When a user saves a preference, the application resolves the existing bucket for that user, preference type, identity, and storage mode, then updates that bucket or creates one only when no matching bucket exists.",
          "That means a normal single-user flow does not blindly insert duplicate preference buckets. For list-style preferences, individual entries are handled separately: re-saving an existing value updates/reorders the existing entry rather than creating another row for the same value. That is why entry-level uniqueness for `bucket + valueHash` is still a sensible constraint, while main bucket uniqueness is not the only thing protecting the feature."
        ]
      },
      {
        heading: "Implementation I Delivered",
        body: [
          "I reviewed the access patterns first, then implemented separate indexes only where the application genuinely queried by a distinct shape. The existing scoped lookup index stayed in place, one new composite index supported the primary user-preference bucket fetch, and another composite index supported a background process that filters by type and modified time.",
          "I initially evaluated the primary composite index as a possible unique index because the business rule is one active preference bucket per user context. After reviewing how the feature writes data, the important distinction became clear: the composite index was required for fast lookup, but `unique=true` on that main lookup was not required for functional correctness because the save flow already resolves and updates the existing bucket."
        ]
      },
      {
        heading: "Indexing Review Framework",
        body: [
          "Before finalizing the change, I checked whether the application filtered on each attribute, how frequently the query ran, whether the table volume justified an index, how selective the values were, and whether any existing index already covered the same leftmost-prefix pattern.",
          "This review prevented the common mistake of indexing every new attribute by default. The goal was to keep lookup paths fast while protecting write performance, especially because SAP Commerce tables are often touched by APIs, imports, CronJobs, sync jobs, and integrations."
        ]
      },
      {
        heading: "Issue Faced During Deployment",
        body: [
          "The deployment risk appeared when the main preference lookup index was marked unique. Newly introduced dimensions can be empty on historical rows, so the database may treat those rows as duplicate candidates for the unique constraint even though the new application flow is not creating duplicates.",
          "That made the issue a data-history and constraint-scope problem rather than a feature-logic problem. The feature could prevent duplicate main buckets going forward, but a database unique constraint still has to validate everything already present in the table."
        ]
      },
      {
        heading: "Why Unique Was Not Required",
        body: [
          "`unique=true` on the main preference lookup was not the rule that made the feature safe. The feature safety came from resolving the existing bucket by user and preference context before writing, then updating that bucket instead of blindly inserting a new one.",
          "A unique database index on the main bucket could still be useful as a defensive guardrail if future imports, scripts, or direct data fixes bypassed the service path. But it was not the core implementation. Releasing that lookup as a plain composite index preserved the required read performance while keeping duplicate prevention in the controlled save flow.",
          "This does not mean every uniqueness rule was removed. For preference list entries, uniqueness on `bucket + valueHash` is still appropriate because the business rule is different: the same value should not appear twice inside the same list bucket."
        ]
      },
      {
        heading: "Why I Did Not Force A Migration",
        body: [
          "A quick migration looked attractive, but it was not the safest immediate fix. The new attributes did not exist when the older rows were created, so there was no reliable source of truth for backfilling every row. Some records could also require merging, which becomes a business decision because data may be lost depending on which row wins.",
          "The same migration would also need to run safely across every environment with different data volumes and edge cases. Since the application layer already prevented new duplicates, blocking deployment for a rushed, irreversible cleanup would have created more risk than value."
        ]
      },
      {
        heading: "Final Resolution",
        body: [
          "I removed the uniqueness flag from the main preference lookup index while keeping the composite index itself for lookup performance. This allowed the feature to use the intended fast lookup path and preserved the application-level rule that a single user should not get duplicate preference buckets.",
          "The database-level uniqueness rule for the main bucket remains a possible hardening step for later, but it should be introduced only after a deliberate cleanup plan defines how legacy rows should be backfilled, merged, or retained based on approved business rules. Entry-level uniqueness remains valid where the list-entry model needs to prevent duplicate values inside a bucket."
        ]
      },
      {
        heading: "Outcome",
        body: [
          "The feature moved forward without sacrificing performance or forcing unsafe legacy-data changes. The final design separated what was required immediately for runtime performance from what should be handled later as controlled data governance.",
          "The main engineering lesson was that SAP Commerce indexing is not just an items.xml change. It touches query design, data volume, historical records, deployment behavior, and the operational risk of every environment where the platform runs."
        ]
      }
    ],
    takeaways: [
      "Index primary lookup attributes first, then validate every other index against real query behavior.",
      "Multiple indexes on one item type are acceptable only when each supports a distinct access pattern.",
      "Application flow can be the primary duplicate-prevention mechanism for main preference buckets when writes are centralized and controlled.",
      "Use database uniqueness where the business rule needs it, such as preventing duplicate list entries within the same bucket.",
      "A unique index can be a defensive database constraint, but it is not always required on every lookup index for feature correctness.",
      "For new attributes on existing rows, legacy NULL values can block deployment even when the new feature logic is correct.",
      "A reversible metadata change can be safer than a rushed, lossy migration when uniqueness is a hardening layer."
    ]
  },
  {
    id: "regional-payment-order-processing",
    title: "Tracing a Stalled Payment Order",
    eyebrow: "SAP Commerce payment lifecycle",
    summary:
      "A temporary order stayed unresolved even though its scheduled status-check job completed. The investigation uncovered two separate failure points: shared-provider payment-mode configuration could replace the eligible order batch, and an empty provider response could crash the processing path.",
    problem:
      "The job appeared successful, but an eligible temporary order was not progressing and there was no corresponding provider status lookup. Because several payment modes shared one provider, reviewing only the active storefront mode did not reveal the selection issue. A later response with a missing results list also exposed a null-safety gap.",
    resolution:
      "I traced how eligible orders were grouped by provider, reviewed every payment mode using that provider, and corrected the processing-age configuration or disabled unused modes. I also hardened the response handling so a null or empty result is treated as no matching payment and does not stop other temporary orders from being processed.",
    image: "/assets/case-studies/payment-order-flow.svg",
    imageAlt: "Flow diagram showing temporary orders grouped by provider, payment-mode configuration, status lookup, and safe handling of empty responses",
    tags: ["SAP Commerce", "Payment Lifecycle", "CronJob", "Provider Integration", "Configuration", "Null Safety"],
    sections: [
      {
        heading: "Feature Requirement",
        body: [
          "A scheduled process checks eligible temporary orders against the payment provider and uses the returned payment status to decide whether an order can continue through its lifecycle. The process needs to select the right orders, make the status lookup, and keep processing the remaining batch when one response is incomplete.",
          "This is especially important during regional rollouts, where multiple payment modes can share the same provider implementation while carrying different configuration."
        ]
      },
      {
        heading: "What Made It Look Successful",
        body: [
          "The cron job ran without reporting a top-level failure, but the order remained temporary. Logs showed no provider status request for that order, which narrowed the investigation to order selection and grouping before the API call rather than to the provider's status response.",
          "That distinction mattered: a successful scheduler execution does not prove that the expected order reached the provider strategy."
        ]
      },
      {
        heading: "Root Cause: Shared-Provider Grouping",
        body: [
          "The global processor grouped temporary orders by payment provider, not by payment-mode code. Multiple live and test modes therefore contributed to the same provider batch. Some unused modes were missing the minimum and maximum order-age settings used by the selection logic; as the modes were iterated, an empty or differently filtered list could replace the batch collected for that provider.",
          "The active order and its provider reference were valid. A read-only diagnostic showed the order present immediately after its age-window selection, then absent after a later mode sharing the provider replaced the list with fallback orders. The provider strategy received the final list, so it never saw the target order."
        ]
      },
      {
        heading: "Implementation and Configuration Review",
        body: [
          "I compared the complete set of payment modes that used the provider, including modes not exposed in the storefront. Relevant modes were given consistent processing-age values; unused modes were identified for the explicit cron-disable setting instead of being left partially configured.",
          "I compared batch membership before and after each mode was processed, not just the final count. This isolated the overwrite even when the final provider list still contained other orders. The proposed code safeguard is to initialize the fallback list only when the provider has no existing entry, while continuing to merge age-window results.",
          "I also outlined a read-only configuration scan for missing providers, partial or invalid age windows, and fallback modes that follow configured modes within the same provider group. The scan flags risk; it does not change orders or replace runtime verification."
        ]
      },
      {
        heading: "Resilience: Empty Provider Responses",
        body: [
          "Once the order reaches the provider strategy, the response can still be missing its results list. The original path streamed that list without checking it, which could throw a null-pointer exception and abort the cron processing flow.",
          "I added guards for a null response and for null or empty results. Those cases are handled as no approved payment found, with the affected order logged so processing can continue for other orders. Focused unit-test coverage was added for the missing-response cases."
        ]
      },
      {
        heading: "Validation Approach",
        body: [
          "The useful checkpoints are the number of orders collected for the provider, whether the expected order enters the strategy, whether a status lookup is issued for its provider reference, and whether a null or empty response leaves the job able to continue. Each checkpoint separates selection, integration, and response-handling failures."
        ]
      },
      {
        heading: "Engineering Takeaway",
        body: [
          "When a scheduled integration groups work by a shared provider, inspect every configuration record participating in that group, not only the storefront-visible mode. Then make external responses defensive at the boundary so one incomplete result cannot interrupt unrelated work."
        ]
      }
    ],
    takeaways: [
      "A successful cron execution does not guarantee the expected order reached its provider strategy.",
      "A later fallback mode can overwrite an already-selected order in a provider-keyed batch; check membership before and after each update.",
      "Use a read-only configuration scan and regression tests for shared-provider modes with missing configuration.",
      "Validate batch membership and outbound status calls separately from scheduler status.",
      "Treat null and empty provider results as an expected no-match case, not as an unhandled exception.",
      "Log the affected order and continue processing independent orders in the batch."
    ]
  },
  {
    id: "orika-order-mapper-bytecode-limit",
    title: "When Mapping Becomes Too Big",
    eyebrow: "SAP Commerce debugging note",
    summary:
      "A public-safe debugging note on an SAP Commerce OCC startup failure caused by Orika generating an oversized mapper method for a large order response DTO. The generated method crossed the JVM method bytecode limit by just 5 bytes.",
    problem:
      "A colleague's feature enhancement introduced a small DTO change, but server startup failed while Spring was creating the dataMapper dependency. The visible error looked like a bean creation problem, while the real issue was Orika generating a mapper method larger than the JVM allows.",
    resolution:
      "I traced the failure to the generated OrderData to OrderWsDTO mapper, then recommended keeping common fields in Orika mapping while enriching feature-specific response fields directly on the WS DTO after base mapping.",
    image: "/assets/case-studies/orika-bytecode-limit.svg",
    imageAlt: "Diagram showing Orika mapper growth crossing the JVM method bytecode limit",
    tags: ["SAP Commerce", "OCC", "Java", "Orika", "DTO Mapping", "Startup Failure", "Architecture"],
    sections: [
      {
        heading: "Incident Context",
        body: [
          "One of my colleagues was working on a feature enhancement where a small DTO change caused server startup to fail. Once the issue came up, I stepped in to analyze what was failing and why it was happening.",
          "At first, the failure looked like a normal Spring bean creation issue because the stack trace surfaced around a controller dependency. The actual root cause was deeper: Orika generated a mapper method with invalid bytecode size."
        ]
      },
      {
        heading: "Root Cause",
        body: [
          "The key error was `java.lang.ClassFormatError: Invalid method Code length 65540`. The JVM allows a maximum method bytecode size of 65535 bytes, and in this case the generated mapper method crossed that limit by just 5 bytes.",
          "That small overflow was the important clue. The feature change itself was not huge, but the existing order mapper was already very close to the JVM limit. A few additional mapped fields were enough to push it over."
        ]
      },
      {
        heading: "Why It Happened",
        body: [
          "In SAP Commerce OCC, facade data objects are commonly mapped to webservice DTOs through the `dataMapper`, which uses Orika internally. A common example is `OrderData -> OrderWsDTO`.",
          "For smaller DTOs this works smoothly. But when a DTO grows over time with common fields, regional fields, and feature-specific fields, Orika can generate one very large mapping method. At that point, the risk is not the business logic itself. The risk is the size of the generated bytecode."
        ]
      },
      {
        heading: "Failure Chain",
        body: [
          "The failure chain was: controller dependency requires `dataMapper`, `dataMapper` initializes Orika mappings, Orika generates the order mapper, the generated method exceeds the JVM bytecode limit, and Spring cannot finish startup.",
          "This made the issue easy to misread if we only looked at the first visible bean in the stack trace. The controller was only where the dependency surfaced. The mapper generation was where the failure actually happened."
        ]
      },
      {
        heading: "Design Adjustment",
        body: [
          "The safer design was not to remove valid response fields. The better design was to reduce what the automatic mapper was responsible for.",
          "The common order fields can still be mapped using Orika. Feature-specific fields can then be populated directly on the target `OrderWsDTO` through a WS enrichment populator after the base mapping is complete. This keeps the API response unchanged while avoiding growth in the already-heavy generated mapper."
        ]
      },
      {
        heading: "Review Questions",
        body: [
          "During the analysis, the important questions were: is this field needed in every order response, should it be part of the default mapping, can it be populated only for the feature flow, and are we increasing a shared DTO mapper for a use case that is not truly shared?",
          "Those questions changed how I looked at large DTO design. A large DTO is not just a response contract. It can also become a hidden startup risk when too much is pushed through automatic mapping."
        ]
      },
      {
        heading: "Final Takeaway",
        body: [
          "The issue was not that the fields were wrong. The issue was that too many fields were being mapped through one generated Orika method.",
          "Sometimes the cleanest fix is not to remove the field. It is to reduce what the mapper is responsible for."
        ]
      }
    ],
    takeaways: [
      "Generated mapper code can fail at startup when a large DTO crosses the JVM method bytecode limit.",
      "A small feature change can trigger the failure if the existing mapper is already close to the limit.",
      "The first visible Spring bean failure may only be the injection point, not the true root cause.",
      "Large OCC DTOs should not automatically absorb every feature-specific field into default Orika mapping.",
      "Use Orika for common response fields and direct WS DTO enrichment for feature-specific fields when the mapper is already high-risk.",
      "Before adding fields to large order or cart responses, check whether the field is required by every API flow and field-set level."
    ]
  }
];
