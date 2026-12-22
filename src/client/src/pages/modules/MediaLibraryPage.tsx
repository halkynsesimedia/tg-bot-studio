import { Box } from '@mui/material';
import ModuleGuide from '../../components/ModuleGuide';
import PageHeader from '../../components/ui/PageHeader';
import type { ModuleEntry } from '../../registry/modules';
import Library from '../../components/media/Library';
export default function MediaLibraryPage({
  botId,
  module,
}: {
  botId: string;
  module: ModuleEntry;
}) {
  return (
    <Box>
      <PageHeader
        title={module.name}
        subtitle={module.description}
        guide={<ModuleGuide entry={module} key={module.key} />}
      />
      <Library key={botId} botId={botId} />
    </Box>
  );
}
