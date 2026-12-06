import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import ConversationView from '@/ConversationView'
import DesignSystemView from '@/DesignSystemView'
import ModelsView from '@/ModelsView'
import SettingsView from '@/SettingsView'
import { AppProvider } from '@/store/app-context'

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route path="/" element={<ConversationView />} />
          <Route path="/c/:id" element={<ConversationView />} />
          <Route path="/settings" element={<SettingsView />} />
          <Route path="/models" element={<ModelsView />} />
          <Route path="/design-system" element={<DesignSystemView />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppProvider>
    </BrowserRouter>
  )
}
