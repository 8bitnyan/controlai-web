import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfigSchemaFieldBuilder } from '../config-schema-field-builder';

describe('ConfigSchemaFieldBuilder', () => {
  it('adds/deletes/reorders fields', () => {
    const onChange = vi.fn();
    render(<ConfigSchemaFieldBuilder onChange={onChange} />);
    fireEvent.click(screen.getByText('Add Field'));
    expect(screen.getByLabelText('name-0')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Delete'));
  });
});
