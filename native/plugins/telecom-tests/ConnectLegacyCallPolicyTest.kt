package com.connect.messenger

import org.junit.Assert.*
import org.junit.Test

class ConnectLegacyCallPolicyTest {
    @Test fun onlyUnsupportedLegacyNonTelephonyHardwareUsesAppAudio() {
        for(sdk in 28..37)for(phone in listOf(false,true))for(telecom in listOf(false,true))for(connection in listOf(false,true)){
            val expected=sdk in 29..33&&!phone&&!telecom&&!connection
            assertEquals("sdk=$sdk phone=$phone telecom=$telecom conn=$connection",expected,ConnectLegacyCallPolicy.useAppAudio(sdk,phone,telecom,connection))
        }
    }

    @Test fun realmeOverridesAdvertisedTelecomForOutgoingOnlyAndNeverTelephony() {
        for(sdk in 28..37)for(phone in listOf(false,true))for(telecom in listOf(false,true))for(connection in listOf(false,true))for(outgoing in listOf(false,true)){
            val expected=sdk in 29..33&&!phone&&(!telecom&&!connection||outgoing)
            assertEquals(expected,ConnectLegacyCallPolicy.useAppAudio(sdk,phone,telecom,connection,"RMP2106",outgoing))
            assertEquals(sdk in 29..33&&!phone&&!telecom&&!connection,ConnectLegacyCallPolicy.useAppAudio(sdk,phone,telecom,connection,"RMP2105",outgoing))
        }
    }
    @Test fun diagnosticStageNeverTransmitsArbitraryText() {
        assertEquals("TELECOM_CALLBACK",ConnectLegacyCallPolicy.diagnosticStage("TELECOM_CALLBACK"))
        assertEquals("APP_AUDIO_UNAVAILABLE",ConnectLegacyCallPolicy.diagnosticStage("APP_AUDIO_UNAVAILABLE"))
        assertEquals("OTHER",ConnectLegacyCallPolicy.diagnosticStage("arbitrary text/secret"))
        assertNull(ConnectLegacyCallPolicy.diagnosticStage(null))
        assertNull(ConnectLegacyCallPolicy.diagnosticStage(""))
    }
}
