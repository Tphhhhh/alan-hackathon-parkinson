import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { DemoBarre } from './components/DemoBarre'
import { Declencheurs } from './components/Declencheurs'
import { AnalyseEnCours } from './components/AnalyseEnCours'
import { Accueil } from './pages/Accueil'
import { Demo } from './pages/Demo'
import { EspacePatient } from './pages/patient/EspacePatient'
import { TestVideo } from './pages/patient/TestVideo'
import { Boutique } from './pages/patient/Boutique'
import { ListePatients } from './pages/soignant/ListePatients'
import { NouveauPatient } from './pages/soignant/NouveauPatient'
import { FichePatient } from './pages/soignant/FichePatient'
import { Rapport } from './pages/soignant/Rapport'
import { VueMedecinDemo } from './pages/soignant/VueMedecinDemo'

export default function App() {
  return (
    <BrowserRouter>
      <DemoBarre />
      <Declencheurs />
      <AnalyseEnCours />
      <Routes>
        <Route path="/" element={<Accueil />} />
        <Route path="/patient" element={<EspacePatient />} />
        <Route path="/demo" element={<Demo />} />
        <Route path="/apercu-telephone" element={<Demo />} />
        <Route path="/patient/test" element={<TestVideo />} />
        <Route path="/patient/boutique" element={<Boutique />} />
        <Route path="/doctor" element={<VueMedecinDemo />} />
        <Route path="/soignant" element={<ListePatients />} />
        <Route path="/soignant/nouveau" element={<NouveauPatient />} />
        <Route path="/soignant/patient/:id" element={<FichePatient />} />
        <Route path="/soignant/patient/:id/rapport" element={<Rapport />} />
        <Route path="*" element={<Accueil />} />
      </Routes>
    </BrowserRouter>
  )
}
