import { mount } from '@vue/test-utils';
import { describe, it, expect } from 'vitest';
import JsonViewer from '../views/tabs/Network/components/JsonViewer.vue';
import buttonsControl from '../tests/responses/batches/buttonsControl.json';
import DeclarationsSet from '../tests/responses/batches/DeclarationsSet.json';
import EmployeeSet from '../tests/responses/batches/EmployeeSet.json';
import PeriodFilter from '../tests/responses/batches/PeriodFilter.json';
import TimeEventSet from '../tests/responses/batches/TimeEventSet.json';
import UserLoggedSet from '../tests/responses/batches/UserLoggedSet.json';

describe('JsonViewer.vue', () => {

  it('renders buttonsControl data correctly', () => {
    const wrapper = mount(JsonViewer, {
      props: {
        data: buttonsControl,
        initialExpandLevel: 4
      },
    });
    expect(wrapper.html()).toContain('"SaveVis":&nbsp;</span><span class="text-green-400">false');
  });

  it('renders DeclarationsSet data correctly', () => {
    const wrapper = mount(JsonViewer, {
      props: {
        data: DeclarationsSet,
        initialExpandLevel: 4
      },
    });
    expect(wrapper.html()).toContain('"DeclarationName":&nbsp;</span><span class="text-green-400">"Aditivo contrato de trabalho - Home Office"');
  });

  it('renders EmployeeSet data correctly', () => {
    const wrapper = mount(JsonViewer, {
      props: {
        data: EmployeeSet,
        initialExpandLevel: 4
      },
    });
    expect(wrapper.html()).toContain('"Ename":&nbsp;</span><span class="text-green-400">"Renato Ordonho"');
  });

  it('renders PeriodFilter data correctly', () => {
    const wrapper = mount(JsonViewer, {
      props: {
        data: PeriodFilter,
        initialExpandLevel: 4
      },
    });
    expect(wrapper.html()).toContain('PeriodFilter');
  });

  it('renders TimeEventSet data correctly', () => {
    const wrapper = mount(JsonViewer, {
      props: {
        data: TimeEventSet,
        initialExpandLevel: 4
      },
    });
    expect(wrapper.html()).toContain('"__count":&nbsp;</span><span class="text-green-400">"0"');
  });

  it('renders UserLoggedSet data correctly', () => {
    const wrapper = mount(JsonViewer, {
      props: {
        data: UserLoggedSet,
        initialExpandLevel: 4
      },
    });
    expect(wrapper.html()).toContain('"Ename":&nbsp;</span><span class="text-green-400">"RENATO ORDONHO"');
  });
});
