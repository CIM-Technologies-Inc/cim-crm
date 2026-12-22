import type { Metadata } from "next";
import { Suspense } from "react";

import { NewCampaignForm } from "@/components/campaigns/campaign-actions";
import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { getCurrentUser } from "@/lib/authorization/server";
import { fetchCampaignOwners } from "@/lib/campaigns/campaigns";

export const metadata: Metadata = { title: "New campaign" };

const BREADCRUMB = [{ label: "Campaigns", href: "/campaigns" }];

// New campaign (migration 23): a draft needs only a name; the rest is filled in on the
// campaign's page. People who can edit every campaign may also choose its owner.
// create_campaign checks campaigns.create again in the database.
export default function NewCampaignPage() {
  return (
    <>
      <PageHeader
        title="New campaign"
        description="Start a draft. You can fill in the details over time."
        breadcrumb={BREADCRUMB}
      />
      <PageBody>
        <Suspense fallback={<ContentLoading rows={3} />}>
          <NewCampaignContent />
        </Suspense>
      </PageBody>
    </>
  );
}

async function NewCampaignContent() {
  const user = await getCurrentUser();
  if (!user.permissions.includes("campaigns.create")) return <NoAccess />;
  const owners = user.permissions.includes("campaigns.update") ? await fetchCampaignOwners() : [];
  return <NewCampaignForm owners={owners} me={user.id} />;
}
