import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import {
  useController,
  useForm,
  type DefaultValues,
  type FieldValues,
  type Path,
  type PathValue,
  type Resolver,
  type UseFormReturn,
} from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
export { z };

/** A single RHF owner for all sections in a form, including controlled editors. */
export function useStudioForm<T extends FieldValues>(
  defaults: () => T,
  schema: z.ZodType<FieldValues, FieldValues>,
) {
  const [defaultValues] = useState(defaults);
  return useForm<T>({
    defaultValues: defaultValues as DefaultValues<T>,
    mode: 'onChange',
    resolver: zodResolver(schema, undefined, { mode: 'sync' }) as Resolver<T>,
  });
}

/** The functional setter reads RHF's latest value, including changes batched in one event. */
export function useFormField<T extends FieldValues, K extends keyof T & string>(
  form: UseFormReturn<T>,
  key: K,
): [T[K], Dispatch<SetStateAction<T[K]>>] {
  const name = key as unknown as Path<T>;
  const { control, getValues, setValue } = form;
  const { field } = useController({ control, name });
  const write = useCallback(
    (next: SetStateAction<T[K]>) => {
      const current = getValues(name) as T[K];
      const value = typeof next === 'function' ? (next as (previous: T[K]) => T[K])(current) : next;
      if (!Object.is(current, value))
        setValue(name, value as PathValue<T, Path<T>>, { shouldValidate: true, shouldDirty: true });
    },
    [getValues, setValue, name],
  );
  return [field.value as T[K], write];
}
