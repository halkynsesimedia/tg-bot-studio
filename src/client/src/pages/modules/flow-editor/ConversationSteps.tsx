import { useStudioForm, useFormField, z } from '../../../hooks/useStudioForm';
import React, { useState } from 'react';
import { Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { FlowNode } from './flowEditorModel';

const answersSchema = z.object({ answers: z.record(z.string(), z.unknown()) });

interface Props {
  steps: FlowNode[];
  trigger: string;
  onEdit: (id: string, patch: Partial<FlowNode>) => void;
}

export default function ConversationSteps({ steps, trigger, onEdit }: Props) {
  const { t } = useTranslation();
  const answersFormState = useStudioForm(
    () => ({ answers: {} as Record<string, string> }),
    answersSchema,
  );
  const [answers, setAnswers] = useFormField(answersFormState, 'answers');
  const [preview, setPreview] = useState(false);
  return (
    <Stack spacing={2} sx={{ width: '100%', maxWidth: 680, mx: 'auto', p: { xs: 2, sm: 3 } }}>
      <Typography variant="h5" component="h2">
        {t('features.steps')}
      </Typography>
      <Typography>
        {t('flows.triggerValue')} <strong>{trigger}</strong>
      </Typography>
      <Box component="ol" sx={{ m: 0, pl: 3, '& li': { mb: 2 } }}>
        {steps.map((node) => (
          <li key={node.id}>
            <Stack spacing={1.5}>
              <TextField
                fullWidth
                multiline
                label={t(node.type === 'input' ? 'guide.sampleQuestionLabel' : 'flows.messageText')}
                value={node.text ?? ''}
                onChange={(e) => onEdit(node.id, { text: e.target.value })}
              />
              {node.type === 'input' && (
                <TextField
                  size="small"
                  label={t('features.sampleAnswer')}
                  value={answers[node.id] ?? ''}
                  onChange={(e) => setAnswers({ ...answers, [node.id]: e.target.value })}
                  helperText={t('features.previewHint')}
                />
              )}
            </Stack>
          </li>
        ))}
      </Box>
      <Button
        sx={{ alignSelf: 'flex-start' }}
        variant="outlined"
        aria-expanded={preview}
        onClick={() => setPreview(!preview)}
      >
        {t('features.preview')}
      </Button>
      {preview && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={1} aria-live="polite">
            {steps.map((node) => (
              <React.Fragment key={node.id}>
                <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {node.text}
                </Typography>
                {node.type === 'input' && (
                  <Typography
                    sx={{
                      alignSelf: 'flex-end',
                      bgcolor: 'action.selected',
                      borderRadius: 2,
                      px: 2,
                      py: 1,
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {answers[node.id] || t('features.userReplies')}
                  </Typography>
                )}
              </React.Fragment>
            ))}
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}
