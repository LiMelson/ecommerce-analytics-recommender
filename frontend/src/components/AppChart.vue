<script setup>
import ChartCanvas from './ChartCanvas.vue';
import { use } from 'echarts/core';
import { LineChart, BarChart, PieChart } from 'echarts/charts';
import { MarkPointComponent } from 'echarts/components';

use([LineChart, BarChart, PieChart, MarkPointComponent]);
</script>

<template><ChartCanvas /></template>
