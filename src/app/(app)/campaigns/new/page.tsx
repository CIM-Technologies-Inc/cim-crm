import type { Metadata } from "next";
import { Suspense } from "react";

import { NewCampaignForm } from "@/components/campaigns/campaign-actions";
import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { getCurrentUser } from "@/lib/authorization/server";
import { fetchCampaignOwners, fetchCampaignTemplates } from "@/lib/campaigns/campaigns";
import { isId } from "@/lib/settings/format";

export const metadata: Metadata = { title: "New campaign" };

const BREADCRUMB = [{ label: "Campaigns", href: "/campaigns" }];

// New campaign (migration 23): a draft needs only a name; the rest is filled in on the
// campaign's page. People who can edit every campaign may also choose its owner. A template
// (migration 35, ?template=) fills in its fields. create_campaign and
// create_campaign_from_template check campaigns.create again in the database.
export default function NewCampaignPage({ searchParams }: PageProps<"/campaigns/new">) {
  return (
    <>
      <PageHeader title="New campaign" breadcrumb={BREADCRUMB} />
      <PageBody>
        <Suspense fallback={<ContentLoading rows={3} />}>
          <NewCampaignContent searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </>
  );
}

async function NewCampaignContent({
  searchParams,
}: {
  searchParams: PageProps<"/campaigns/new">["searchParams"];
}) {
  const user = await getCurrentUser();
  if (!user.permissions.includes("campaigns.create")) return <NoAccess />;
  const [owners, templates, params] = await Promise.all([
    user.permissions.includes("campaigns.update") ? fetchCampaignOwners() : [],
    fetchCampaignTemplates(),
    searchParams,
  ]);
  const wanted = Array.isArray(params.template) ? params.template[0] : params.template;
  return (
    <NewCampaignForm
      owners={owners}
      me={user.id}
      templates={templates ?? []}
      templateId={wanted && isId(wanted) ? wanted.toLowerCase() : ""}
    />
  );
}
